// One disposable index per admitted snapshot. A text match opens a passage,
// never a person or relationship inferred from other names in that note.
const MemorySearch = (() => {
  const breaks = /[^\p{L}\p{N}\p{M}]+/gu;
  function fold(value) {
    // Remove accents from Latin letters only. Vowel signs in other scripts matter.
    return value.toLowerCase().normalize("NFD").replace(/(\p{Script=Latin})\p{M}+/gu,"$1")
      .normalize("NFC").replace(breaks," ").trim();
  }
  function query(value) {
    const raw=value.trim().toLowerCase();
    const key=fold(raw);
    const words=key.split(" ");
    const reverse=words.length===2 && words.every(w=>w.length>=2) ? words[1]+" "+words[0] : "";
    return {raw,key,reverse,words};
  }
  function field(value) {
    return {value, lower:value.toLowerCase(), key:fold(value)};
  }
  function match(f,q) {
    if (f.lower.includes(q.raw)) return 1;
    if (q.key && f.key.includes(q.key)) return 2;
    if (q.reverse && f.key.includes(q.reverse)) return 3;
    return 0;
  }
  // Map a folded result back to the original spelling without modifying the source.
  function span(value,term) {
    if (!value || !term) return;
    const q=query(term);
    const index=value.toLowerCase().indexOf(q.raw);
    if (index>=0) return [index,index+q.raw.length];
    if (!q.key) return;
    const key=fold(value);
    const phrase=key.includes(q.key)?q.key:q.reverse;
    if (!phrase || !key.includes(phrase)) return;
    const start=key.indexOf(phrase), end=start+phrase.length;
    let at=0, first=null;
    for (const token of value.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) {
      const word=fold(token[0]);
      if (!word) continue;
      if (first===null && at+word.length>start) first=token.index;
      if (at+word.length>=end) return [first,token.index+token[0].length];
      at+=word.length+1;
    }
  }
  function excerpt(hit,term) {
    const s=hit.value;
    const [start,end]=span(s,hit.term||term) || [0,0];
    const line=s.lastIndexOf("\n",start-1)+1;
    const next=s.indexOf("\n",end);
    const left=Math.max(line,start-32);
    const right=Math.min(next<0?s.length:next,Math.max(start+90,end+42));
    const text=s.slice(left,right).replace(/^\s*[-*]\s+/u,"").replace(/\s+/gu," ").trim();
    return (left>line?"…":"")+text+(right<s.length && right!==next?"…":"");
  }
  function nameFields(e) {
    return [...new Set([e.name,e.groupedReference,...(e.aliases||[]),...e.mentions.map(m=>m.name)])]
      .filter(Boolean).map(field);
  }
  function nameRank(fields,q) {
    if (!q.raw) return 0;
    let rank=Infinity;
    for (const f of fields) {
      if (f.lower===q.raw || (q.key && f.key===q.key)) return 0;
      if (q.reverse && f.key===q.reverse) rank=Math.min(rank,1);
      else if (q.key && f.key.startsWith(q.key)) rank=Math.min(rank,2);
      else if (match(f,q)) rank=Math.min(rank,3);
    }
    return rank;
  }
  function build(board,notes,records) {
    const people=new Map(), documents=new Map(), spellings=new Map();
    const entities=[];
    function add(doc,value,label,view,rank) {
      if (!value || typeof value!=="string" || doc.seen.has(value)) return;
      doc.seen.add(value);
      doc.fields.push({...field(value),label,view,rank});
    }
    for (const n of notes) {
      const doc={note:n,fields:[],seen:new Set()};
      documents.set(n.id,doc);
      add(doc,n.title,"Title","summary",0);
      add(doc,n.summary,"Summary","summary",1);
      for (const d of n.decisions) add(doc,d,"Decision","summary",1);
      for (const a of n.actions) {
        for (const v of [a.text,a.owner,a.due,a.status]) add(doc,v,"Action","summary",1);
      }
      add(doc,n.detail,"Meeting notes","summary",1);
      for (const item of n.supplements||[]) add(doc,item.text,item.label,"summary",item.clarification?4:1);
      for (const v of [n.headline,n.brief]) add(doc,v,"Briefing","summary",2);
      for (const v of [topicLabel(n.topic),n.topic,n.date,n.origin.kind]) add(doc,v,"Note details","summary",5);
      for (const r of records.get(n.id)||[]) {
        // A review names multiple candidates. Its metadata is not evidence
        // that all of them occur in each source under review.
        if (r.type==="review" && r.data.review_kind==="identity") continue;
        add(doc,recordSearchText(r),"Recorded link","links",4);
        for (const c of r.citations||[]) if(c.note===n.id) add(doc,c.passage,"Citation","links",4);
      }
      add(doc,n.text,"Raw text","raw",2);
      add(doc,n.note_prefix,"Saved note","original",5);
      for (const [word,hint] of Object.entries(n.name_spellings||{})) {
        if (!n.name_mentions?.includes(word) || typeof hint!=="string") continue;
        const key=fold(hint);
        if (!spellings.has(key)) spellings.set(key,[]);
        spellings.get(key).push({id:n.id,word});
      }
      for (const name of n.name_mentions||[]) {
        if (typeof name!=="string" || !name || ![n.title,n.note_prefix,n.text].some(s=>s?.includes(name))) continue;
        const key=name.toLowerCase();
        if (!people.has(key)) people.set(key,{name,names:[field(name)],notes:[]});
        const item=people.get(key);
        if (item.name===key && name!==key) item.name=name;
        if (!item.notes.includes(n)) item.notes.push(n);
      }
    }
    for (const node of board.entities) {
      const docs=node.mentions.map(m=>documents.get(m.source_id)).filter(Boolean);
      if (!docs.length) continue;
      const names=nameFields(node);
      entities.push({node,names,notes:docs.map(doc=>doc.note).sort(newest)});
      for (const entry of node.mentions) {
        const doc=documents.get(entry.source_id);
        if (!doc) continue;
        for (const fact of entry.facts) add(doc,fact,"Fact","facts",2);
        add(doc,entry.basis,"Mention","facts",2);
        for (const value of [node.name,entry.name,node.groupedReference]) add(doc,value,"Linked name","facts",4);
      }
    }
    for (const doc of documents.values()) {
      doc.fields.sort((a,b)=>a.rank-b.rank);
      delete doc.seen;
    }
    const byId=new Map(entities.map(item=>[item.node.id,item]));
    const questions=(board.records||[]).filter(r=>r.type==="review" &&
      r.data.review_kind==="identity" && r.data.status==="needs_review" && r.endpoints.length>1);
    return {board,entities,documents,people:[...people.values()],byId,questions,spellings};
  }
  function terms(index,value) {
    const q=query(value);
    q.aliases=[];
    q.candidates=new Map();
    if (!q.key || q.key.length<2) return q;
    for (const item of index.spellings.get(q.key)||[]) {
      if (!q.candidates.has(item.id)) q.candidates.set(item.id,[]);
      q.candidates.get(item.id).push({...query(item.word),spelling:true});
    }
    const named=index.entities.filter(e=>nameRank(e.names,q)<=1);
    // Follow explicitly recorded spellings. Never associate a new person
    // with a note, or invent a transliteration, in response to a search.
    for (const {node,names} of named) {
      for (const f of names) {
        if (f.key===q.key || f.key===q.reverse || f.key.length<2) continue;
        if (q.words.length>1 && !f.key.includes(" ") && !node.aliases?.includes(f.value)) continue;
        q.aliases.push(query(f.value));
      }
      for (const r of index.questions) {
        if (!r.endpoints.includes(node.id)) continue;
        for (const other of r.endpoints) {
          const candidate=index.byId.get(other);
          if (!candidate || other===node.id) continue;
          for (const n of candidate.notes) {
            if (!r.notes.includes(n.id)) continue;
            if (!q.candidates.has(n.id)) q.candidates.set(n.id,[]);
            q.candidates.get(n.id).push(query(candidate.node.name));
          }
        }
      }
    }
    return q;
  }
  // Suggested identity matches need complete words in the source itself.
  // The finder still accepts partial input while the user types.
  function namePassage(doc,q) {
    for (const term of [q,...(q.aliases||[])]) {
      if (!term.key) continue;
      const hit=doc.fields.find(f=>!["facts","links"].includes(f.view) && f.rank!==4 &&
        (" "+f.key+" ").includes(" "+term.key+" "));
      if (hit) return {...hit,term:term.raw};
    }
  }
  function lookup(doc,q) {
    if (!q.raw) return {view:"summary",rank:0};
    // Prefer a name in the supplied text over a later annotation about it.
    const direct=doc.fields.find(f=>match(f,q));
    if (direct && (direct.rank<2 || direct.view==="raw")) return direct;
    for (const alias of q.aliases||[]) {
      const hit=doc.fields.find(f=>(" "+f.key+" ").includes(" "+alias.key+" "));
      if (hit && (!direct || hit.rank<direct.rank || hit.view==="raw"))
        return {...hit,term:alias.raw,rank:6,label:"Alternate spelling · "+hit.label};
    }
    if (direct) return direct;
    for (const candidate of q.candidates?.get(doc.note.id)||[]) {
      const hit=candidate.spelling?namePassage(doc,candidate):doc.fields.find(f=>match(f,candidate));
      if (hit) return {...hit,term:candidate.raw,rank:7,
        label:(candidate.spelling?"Possible spelling · ":"Possible match · ")+hit.label};
    }
  }
  function passages(index,q,pool) {
    const rows=[];
    for (const note of pool) {
      const hit=lookup(index.documents.get(note.id),q);
      if (hit) rows.push({note,hit});
    }
    return rows.sort((a,b)=>a.hit.rank-b.hit.rank||newest(a.note,b.note));
  }
  function partialTitles(index,q,pool) {
    // Last resort only. A single matching name part is not an identity match.
    if (q.words.length!==2 || q.words.some(word=>word.length<3)) return [];
    const hits=[];
    for (const note of pool) {
      const title=index.documents.get(note.id).fields.find(f=>f.label==="Title");
      if (!title) continue;
      const part=q.words.find(word=>title.key.split(" ").includes(word));
      if (part) hits.push({note,hit:{...title,term:part,label:"Partial title match"}});
    }
    return hits;
  }
  function rawTerm(index,note,term) {
    if (!term) return "";
    const doc=index.documents.get(note.id);
    const raw=doc?.fields.find(f=>f.view==="raw") || field(note.text);
    const q=terms(index,term);
    if (match(raw,q)) return term;
    return [...q.aliases,...(q.candidates.get(note.id)||[])].find(alias=>
      (" "+raw.key+" ").includes(" "+alias.key+" "))?.raw || "";
  }
  return {build,query,terms,span,excerpt,nameRank,passages,partialTitles,lookup,rawTerm,namePassage};
})();

let finderIndex;
function searchIndex() {
  if (!finderIndex || finderIndex.board!==snapshot) finderIndex=MemorySearch.build(snapshot,allMemories,recordsByNote);
  return finderIndex;
}

function showSearchCoverage(empty) {
  const total=snapshot.coverage?.total;
  if (!snapshot.live || !(total>snapshot.notes.length)) return;
  const count=snapshot.notes.length+" of "+total+" notes are searchable.";
  empty.append(element("p","",count),actionButton("See coverage",()=>{
    if ($("finder").open) $("finder").close();
    showImprintView("sync");
  },"text-button"));
}
