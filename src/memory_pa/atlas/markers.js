// The fictional archive has illustrated emblems. Other workspaces use their recorded
// entity kinds and names; personal markers never infer anyone's appearance.
const AtlasArt = (() => {
  const ns = "http://www.w3.org/2000/svg";
  const pigments = {
    ember: ["#ffe4a4", "#ff955f", "#cc5741"],
    coral: ["#ffaba0", "#ee6651", "#ac423c"],
    honey: ["#fff3b3", "#f8c25a", "#c98539"],
    mint: ["#d3f3ce", "#8ac3a0", "#508d7c"],
    lake: ["#a5e2e1", "#60abbd", "#3f7488"],
    blue: ["#92bddd", "#5788b1", "#3f5c83"],
    night: ["#8f9bb0", "#596781", "#39455e"],
    iris: ["#dec9f1", "#ac90d0", "#775b9b"],
    plum: ["#f1c2d6", "#cd8ba4", "#9e617e"],
    cream: ["#fffdf0", "#eee7cf", "#c8bba3"]
  };
  const controls = {
    network: '<circle cx="5" cy="15" r="2.7"/><circle cx="18.5" cy="17.5" r="2.7"/><circle cx="13" cy="5.5" r="3"/><path d="m7 13 4-5m3 0 3 7M8 15.5l8 1.5"/>',
    layers: '<path d="m12 3 10 5-10 5L2 8zM2.5 12l9.5 5 9.5-5M2.5 16l9.5 5 9.5-5"/>',
    latest: '<path d="M3 12a9 9 0 1 0 2-5.65L3 8.5m0-5v5h5M12 7v5l3.5 2"/>',
    create: '<path d="M5 12h14M12 5v14"/>',
    star: '<path d="m12 2 3.05 6.28 6.95 1-5 4.94 1.18 6.9L12 17.9l-6.18 3.22L7 14.22 2 9.28l6.95-1z"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    settings: '<path d="M3 7h9m4 0h5M3 17h4m4 0h10"/><circle cx="14" cy="7" r="2.5"/><circle cx="9" cy="17" r="2.5"/>',
    list: '<path d="M8 6h13m-13 6h13M8 18h13M3 6h.1M3 12h.1M3 18h.1" stroke-width="2"/>',
    timeline: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18M8 13h2m4 0h2M8 16h2"/>',
    book: '<path d="M3 4.5c3.4-.9 6.3-.3 9 1.7 2.7-2 5.6-2.6 9-1.7v14c-3.4-.9-6.3-.3-9 1.7-2.7-2-5.6-2.6-9-1.7zM12 6.2v14"/>',
    map: '<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m16.5 7.5-3 6-6 3 3-6z"/>',
    update: '<circle cx="12" cy="12" r="9.25"/><path d="M12 16.5v-9m-4 4 4-4 4 4"/>',
    spark: '<path d="m12 2 2.1 6.9L21 11l-6.9 2.1L12 20l-2.1-6.9L3 11l6.9-2.1z"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.4"/><path d="m15.5 15.5 4.6 4.6"/>',
    document: '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',
    arrow: '<path d="M5 12h13m-5-5 5 5-5 5"/>',
    back: '<path d="M19 12H6m5 5-5-5 5-5"/>',
    link: '<path d="m10 14 4-4m-5 1-2 2a3.5 3.5 0 0 0 5 5l3-3m0-2 2-2a3.5 3.5 0 0 0-5-5l-3 3"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>',
    close: '<path d="m6.5 6.5 11 11m0-11-11 11"/>',
    fit: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5"/>',
    calendar: '<rect x="4" y="5.5" width="16" height="15" rx="2"/><path d="M8 3v5m8-5v5M4 10h16"/>',
    check: '<path d="m4 12 4 4L19 5"/>',
    task: '<rect x="3" y="4" width="17" height="17" rx="3"/><path d="m7 12 3 3 6-7"/>',
    projects: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5h8v2M3 12h18"/>',
    people: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5"/>'
  };
  const symbols = {
    imprint: '<circle cx="40" cy="40" r="25" fill="#e8efe1"/><path d="M25 38c0-19 30-19 30 0v6m-24 5c2-3 2-7 2-11a7 7 0 0 1 14 0c0 8-1 13-4 18m-7-4c3-4 4-8 4-14m14 12-2 4" stroke="#487058" stroke-width="2.6"/>',
    ember: '<path d="M16 50c0-12 10-18 14-24 3-4 4-9 4-15 8 4 13 12 14 20 4-2 7-6 8-10 9 9 12 19 10 31-2 13-12 18-25 18-15 0-25-7-25-20Z" fill="url(#paint-ember)" stroke="#af513e"/><path d="M24 39c2-4 5-6 8-9" stroke="#ffe1ad" stroke-width="4"/><path d="M31 50v3m18-4v3" stroke="#553c34" stroke-width="4"/><path d="M37 57q4 4 8-1" stroke="#734637"/>',
    lantern: '<path d="M27 26v-8c0-16 26-16 26 0v8" stroke="#526954" stroke-width="5"/><path d="M28 24v-6c0-7 4-11 10-12" stroke="#acc2a2" stroke-width="2"/><path d="m24 26 32 1 5 33q-21 9-42-1z" fill="url(#paint-honey)" stroke="#987342"/><path d="m30 30-4 24q3 3 5 3l4-27z" fill="#fff3c0" stroke="none"/><path d="M34 55q-4-6 4-14 1 5 4 6l2-8q11 15 0 19z" fill="#f38c49" stroke="#da8949" stroke-width="1.5"/><path d="m22 25 7-6 23 1 7 7-5 3-28-1zM19 58q21 5 42 0l3 6q-2 6-24 7-21-1-24-6z" fill="url(#paint-mint)" stroke="#4d7560"/><path d="m24 31-4 25m35-24 4 24" stroke="#627861" stroke-width="3"/>',
    shield: '<g transform="rotate(-11 40 40)"><ellipse cx="41" cy="41" rx="28" ry="31" fill="url(#paint-coral)" stroke="#964b42"/><ellipse cx="41" cy="40" rx="22" ry="25" fill="url(#paint-cream)" stroke="#cda28c" stroke-width="1"/><ellipse cx="41" cy="40" rx="17" ry="19" fill="#de6855" stroke="none"/><ellipse cx="41" cy="40" rx="12.9" ry="14.6" fill="url(#paint-blue)" stroke="#506c88" stroke-width="1.2"/><path d="m41 28 3 8 8 .6-6 5.5 1.7 8-6.7-4-6.8 4 1.7-8-6-5.5 8.2-.6z" fill="#fff6d9" stroke="none"/><path d="M19 35q3-15 16-19" stroke="#ffceaf" stroke-width="3"/></g>',
    web: '<path d="M17 35c0-14 8-24 23-24 16 0 25 12 24 27-1 13-7 20-15 27q-8 7-16 0c-10-8-16-17-16-30z" fill="url(#paint-coral)" stroke="#873f3d"/><g stroke="#a94a42" stroke-width="1.5"><path d="m40 42 1-29m-1 29L24 17m16 25 19-23m-19 23-21-9m21 9 23-9m-23 9-14 17m14-17 14 18m-14-18v25M24 22q16 11 33 2m-37 7q20 12 41 2m-39 20q18 0 35 1m-26 8q10-3 19 0"/></g><path d="M20 34q7 3 16 11-6 11-13 1zM60 34q-8 3-16 11 6 11 13 1z" fill="#fcf5df" stroke="#343f45" stroke-width="2.7"/><path d="M24 25q3-7 9-9" stroke="#ffb19b" stroke-width="3"/>',
    armor: '<path d="m14 37 4-17 10-8 24 1 11 10 2 29-12 13-24 1-15-13z" fill="url(#paint-night)" stroke="#354453"/><path d="m16 34 8-10 7 6 19 1 7-6 7 9-6 22-9 8-18-1-11-10z" fill="url(#paint-blue)" stroke="#3d5068"/><path d="m21 35 17 5-2 5-13-4zm38 0-16 5 2 5 12-4z" fill="#c8f8e4" stroke="#435b6a"/><path d="m30 53 5-5 11 1 5 5-3 7-16-1z" fill="#65738a" stroke="#455168"/><path d="m26 20 5-4 15 1" stroke="#c7cddd" stroke-width="3"/><path d="m10 37 6-3 2 18-6 1zm55-3 5 4-2 16-5-2z" fill="#5d7080" stroke="#455568"/>',
    flask: '<path d="M31 14h17v17l16 25q6 12-9 13H24q-14 0-9-12l17-27z" fill="url(#paint-cream)" stroke="#648e83"/><path d="M26 45q8-4 15 1t15-1l7 13q3 8-8 9H24q-11-1-7-9z" fill="url(#paint-mint)" stroke="#659c80"/><rect x="28" y="12" width="23" height="7" rx="3" fill="#a0c8b5" stroke="#648c7a"/><path d="m25 49-5 9" stroke="#e1f4cf" stroke-width="3.8"/><circle cx="47" cy="54" r="3.8" fill="#d9f0ae" stroke="none"/><circle cx="35" cy="59" r="2.5" fill="#b8dba3" stroke="none"/><circle cx="51" cy="7" r="3" fill="#a2cdb3" stroke="#81a993" stroke-width="1.3"/><circle cx="58" cy="15" r="1.9" fill="#a2cdb3" stroke="none"/>',
    wings: '<path d="M35 37 8 18q-5 13 5 24h-2q4 9 17 13l10 2zm10 0 27-19q5 13-5 24h2q-4 9-17 13l-10 2z" fill="url(#paint-cream)" stroke="#778584"/><path d="m11 25 20 15m-17-4 17 11m37-22L49 40m17-4L49 47" stroke="#cc6b58" stroke-width="3"/><path d="m28 36 12-6 13 7 3 15-10 13H33l-9-12z" fill="url(#paint-night)" stroke="#4c5361"/><path d="m25 40 14 2 14-2-3 8-9 3-4-2-6 1z" fill="url(#paint-coral)" stroke="#4d4b50"/><path d="m29 41 8 2m6 0 6-1" stroke="#ffd3a6" stroke-width="2.2"/><path d="m35 57 5 4 6-5" stroke="#aeb8bb"/>',
    panther: '<path d="m16 32 4-21 16 11 11 1 14-12 4 23-2 18-16 16-12-1-17-14z" fill="url(#paint-iris)" stroke="#615175"/><path d="m21 18 3 13 8-7zm37 1-9 6 10 6z" fill="#674e82" stroke="none"/><path d="m21 37 15 6-3 6-11-5zm38 0-15 6 3 6 11-5z" fill="#f7dd95" stroke="#62506d"/><path d="m35 52 5-3 6 3-6 5z" fill="#685777" stroke="none"/><path d="m24 50 6 5m21-1 6-5m-18 9 1 5M36 25l4 9 5-9" stroke="#dac4e1" stroke-width="2.2"/>',
    folio: '<g transform="rotate(7 40 40)"><rect x="19" y="16" width="43" height="54" rx="5" fill="url(#paint-ember)" stroke="#9b634a"/><rect x="23" y="20" width="34" height="44" rx="2" fill="#fff3d5" stroke="#c2a685" stroke-width="1.5"/><path d="M31 18v-4h5q0-7 5-7t5 7h5v8H31z" fill="url(#paint-honey)" stroke="#9f804c"/><path d="m29 33 3 3 5-6m-8 15 3 3 5-6" stroke="#739277" stroke-width="2.6"/><path d="M42 34h9m-9 12h9m-22 9h17" stroke="#b9aa8b"/></g>',
    crate: '<path d="m12 34 27-14 28 12-25 15z" fill="url(#paint-honey)" stroke="#a28150"/><path d="m12 34 29 12v23L13 56z" fill="url(#paint-ember)" stroke="#9e714c"/><path d="m41 46 26-14-1 25-25 12z" fill="#d19660" stroke="#977351"/><path d="m22 28 29 12 10-5-29-12z" fill="#fff0be" stroke="none"/><path d="m23 41 9 4v10l-9-4z" fill="#f8ecd0" stroke="none"/><path d="m47 48 11-6" stroke="#815d44"/><path d="m31 19 1-8m8 7 4-7" stroke="#a49a7b" stroke-width="2.5"/>',
    book: '<path d="m8 23 28-4 6 4 27-5 3 40-28 7-8-3-25 3z" fill="url(#paint-lake)" stroke="#4b7480"/><path d="M12 19q14-7 26 0l4 5q9-11 25-9l1 39q-17 0-26 9-11-7-26-4z" fill="url(#paint-cream)" stroke="#a89e83"/><path d="m39 22 3 37m-23-31q8-3 14 0m-13 7q8-3 14 0m14-8 12-4m-12 12 12-4" stroke="#baa989" stroke-width="1.8"/><path d="m54 16 7-1 1 20-4-2-4 4z" fill="#dd785a" stroke="none"/>',
    clinic: '<path d="M29 28v-8q1-6 6-6h10q7 0 7 6v8" stroke="#55786e" stroke-width="5"/><rect x="11" y="26" width="58" height="39" rx="10" fill="url(#paint-mint)" stroke="#517968"/><path d="M14 35q25 9 51 0" stroke="#74a78d"/><path d="M35 37h9v7h7v9h-7v7h-9v-7h-7v-9h7z" fill="#fff2ca" stroke="#80a488" stroke-width="1.4"/><path d="M18 33q3-4 10-4" stroke="#d7ecc6" stroke-width="3"/>',
    desk: '<g transform="rotate(-6 40 40)"><rect x="18" y="9" width="44" height="60" rx="8" fill="url(#paint-night)" stroke="#435161"/><rect x="23" y="17" width="34" height="39" rx="4" fill="url(#paint-mint)" stroke="#54687a"/><path d="m39 23 3 8 8 3-8 3-3 9-4-9-7-3 7-3z" fill="#fff0b2" stroke="none"/><circle cx="40" cy="62" r="2" fill="#b1becb" stroke="none"/><path d="M25 13h16" stroke="#bec9d4" stroke-width="2"/></g>',
    pot: '<path d="M20 38h40l-4 21q-1 9-16 10-16-1-18-9z" fill="url(#paint-mint)" stroke="#527d6a"/><path d="M19 40h-7q-7 2-1 8l10 3m39-11h7q7 2 1 8l-10 3" stroke="#5b8070" stroke-width="4"/><path d="M17 36q3-12 22-12t24 12l-2 4q-21 5-43 0z" fill="url(#paint-cream)" stroke="#88977f"/><ellipse cx="40" cy="24" rx="7" ry="4" fill="url(#paint-honey)" stroke="#a88452"/><path d="m26 47 2 9" stroke="#d5edca" stroke-width="3.4"/><path d="M27 20q-6-4-1-10m21 8q5-6 1-12" stroke="#97a59b" stroke-width="2.4"/>',
    watering: '<path d="M49 27q23-9 19 12-1 9-14 14" stroke="#517991" stroke-width="6"/><path d="m28 44-15-9-2 4 14 18z" fill="url(#paint-lake)" stroke="#507d8a"/><path d="m8 32 8-7 4 7-8 8z" fill="url(#paint-cream)" stroke="#9f9b7b"/><path d="m27 31 29 1 4 24q-2 11-19 12-19-2-19-10z" fill="url(#paint-lake)" stroke="#4d7d8c"/><ellipse cx="41" cy="31" rx="14" ry="4" fill="#719ca2" stroke="#507d8a"/><path d="M30 42q-3 6-3 12" stroke="#c7e9dc" stroke-width="3"/><path d="m8 23 1-4m-5 9-2-2" stroke="#6fa5bb" stroke-width="2.6"/>',
    roof: '<path d="m15 43 25-18 25 18-5 4v16l-38 2V47z" fill="url(#paint-cream)" stroke="#8a9476"/><path d="m10 43 29-24 31 22-5 7-25-18-25 20z" fill="url(#paint-mint)" stroke="#69856b"/><path d="M41 27q1-10 7-15m-6 8q-9 0-11-11 10 0 13 8m1-1q1-12 13-13-1 11-13 13" fill="#8abd88" stroke="#5f8b69"/><path d="M32 65V48h14v16" fill="url(#paint-honey)" stroke="#a89368"/><circle cx="42" cy="57" r="1.3" fill="#7b795d" stroke="none"/>',
    lift: '<rect x="17" y="12" width="47" height="58" rx="6" fill="url(#paint-iris)" stroke="#786987"/><rect x="23" y="28" width="33" height="37" rx="2" fill="url(#paint-cream)" stroke="#827d91"/><path d="M40 29v35" stroke="#9c94a6"/><path d="m28 22 4-5 4 5m8-5 4 5 4-5" stroke="#fff1c8" stroke-width="2"/><path d="m27 35 6-4m-5 11 8-6" stroke="#fff7df" stroke-width="2.6"/><circle cx="60" cy="43" r="1.5" fill="#fff1c8" stroke="none"/>',
    robot: '<path d="M40 22V13" stroke="#658387" stroke-width="3"/><circle cx="40" cy="10" r="4" fill="url(#paint-ember)" stroke="#a67650"/><rect x="12" y="30" width="8" height="22" rx="3" fill="#779196" stroke="#586e78"/><rect x="61" y="30" width="8" height="22" rx="3" fill="#779196" stroke="#586e78"/><rect x="18" y="21" width="45" height="38" rx="11" fill="url(#paint-lake)" stroke="#537786"/><rect x="24" y="30" width="33" height="17" rx="7" fill="#445965" stroke="#526977"/><circle cx="32" cy="38" r="3" fill="#f7dd95" stroke="none"/><circle cx="48" cy="38" r="3" fill="#f7dd95" stroke="none"/><path d="M36 52h9" stroke="#5c7175"/><path d="M27 60h27l4 7H22z" fill="url(#paint-cream)" stroke="#839496"/><path d="M25 26q3-3 9-3" stroke="#d5e8e0" stroke-width="2"/>',
    studio: '<path d="M11 42q-2-17 16-26 20-10 37 6 12 13-1 22-5 3-12 1-7-2-8 4-1 4 3 8 7 9-5 12-21 4-30-20z" fill="url(#paint-cream)" stroke="#9a9079"/><ellipse cx="27" cy="37" rx="6" ry="5" fill="url(#paint-coral)" stroke="#b97563"/><ellipse cx="39" cy="25" rx="5" ry="4" fill="url(#paint-honey)" stroke="#bc9b60"/><ellipse cx="54" cy="29" rx="5" ry="4" fill="url(#paint-lake)" stroke="#72989b"/><ellipse cx="23" cy="51" rx="5" ry="4" fill="url(#paint-mint)" stroke="#81a185"/><ellipse cx="36" cy="58" rx="4" ry="5" fill="#b8af96" stroke="#a29781"/>',
    terminal: '<rect x="10" y="15" width="60" height="44" rx="7" fill="url(#paint-night)" stroke="#4e6066"/><rect x="15" y="21" width="50" height="31" rx="3" fill="#476771" stroke="#465d65"/><path d="m22 30 7 6-7 6m12 1h10" stroke="#c5efd3" stroke-width="3.5"/><path d="m35 59-2 6-9 2h32l-9-2-2-6z" fill="url(#paint-cream)" stroke="#849698"/><path d="M17 18h19" stroke="#c4d4d0" stroke-width="2"/>',
    coins: '<path d="M12 45h37v15q-2 7-19 8-17-1-18-8z" fill="url(#paint-honey)" stroke="#aa8048"/><ellipse cx="30" cy="45" rx="18" ry="7" fill="#fae6a2" stroke="#ad8e53"/><path d="M15 52q15 8 30 0m-29 7q15 7 29 0" stroke="#bb9049"/><g transform="rotate(13 49 34)"><ellipse cx="49" cy="35" rx="17" ry="23" fill="url(#paint-honey)" stroke="#a77a42"/><ellipse cx="49" cy="34" rx="12" ry="17" stroke="#ca9d53"/><path d="m49 24 5 10-5 10-6-10z" fill="#fff0b4" stroke="#cda05e" stroke-width="1.5"/></g>',
    leaf: '<path d="M22 58C9 35 26 17 65 10c2 28-9 49-33 50z" fill="url(#paint-mint)" stroke="#57826b"/><path d="M17 69q13-24 39-48m-27 30 1-15m9 3 14-2" stroke="#649077" stroke-width="2.6"/><path d="M25 35q4-9 13-13" stroke="#d9ecc7" stroke-width="3"/>',
    drafting: '<g transform="rotate(-8 40 40)"><path d="M13 16v49h55L18 16zM23 38l18 17H23z" fill="url(#paint-honey)" fill-rule="evenodd" stroke="#a08050"/><path d="M16 27h4m-4 9h4m-4 9h4m-4 9h4" stroke="#ad8b57"/><path d="m28 57 4-12 28-26 7 8-28 25z" fill="url(#paint-lake)" stroke="#577e84"/><path d="m28 57 4-12 7 7z" fill="#ead3a5" stroke="#a99374"/><path d="m28 57 2-5 3 3z" fill="#59656b" stroke="none"/></g>',
    umbrella: '<path d="M40 12v47q0 10 8 10 7 0 8-8" stroke="#746d62" stroke-width="4.5"/><path d="M9 42c3-16 14-25 31-25 16 0 27 9 31 25q-8-5-15 1-7-6-16 0-8-6-16 0-8-6-15-1z" fill="url(#paint-coral)" stroke="#9e665a"/><path d="M40 18q-11 7-16 23m16-23q11 8 16 23" stroke="#c77966"/><path d="M18 33q5-8 12-10" stroke="#f6bba2" stroke-width="2.8"/>',
    person: '<path d="M18 62q1-17 22-18 20 1 23 18l-6 7H23z" fill="var(--token-color,#819e9a)" stroke="#667f75"/><circle cx="40" cy="32" r="20" fill="url(#paint-cream)" stroke="#8e9a88"/><path d="M25 27q3-8 11-10" stroke="#fff9e4" stroke-width="3"/>',
    company: '<path d="m13 66 2-35 13-4v39zm16 0V16l24-5 2 55zm26-27 12 4v23H55z" fill="var(--token-color,#8aadb1)" stroke="#687e7c"/><path d="M34 22h4m6-1h4m-14 8h4m6-1h4" stroke="#fcf4d8" stroke-width="3"/><path d="M12 67h57" stroke="#677c74" stroke-width="3"/>',
    project: '<path d="M29 28v-7q0-4 5-4h12q5 0 5 4v7" stroke="#788278" stroke-width="5"/><rect x="11" y="27" width="58" height="38" rx="8" fill="var(--token-color,#a89abe)" stroke="#707e79"/><path d="M13 40q26 5 54 0" stroke="#718078"/><path d="M19 32h14" stroke="#f8edcf" stroke-width="2.8"/>',
    topic: '<path d="m13 21 18-6 7 5 19-5 9 5-1 45-18 5-11-5-18 5-5-5z" fill="url(#paint-mint)" stroke="#648877"/><path d="m31 17 2 43m15-39 1 43" stroke="#edf0d3" stroke-width="2.8"/><path d="m19 40 7-5 11 8 13-13 10 4" stroke="#c87b51" stroke-dasharray="3 3"/>',
    event: '<rect x="12" y="18" width="56" height="48" rx="8" fill="url(#paint-cream)" stroke="#9a886e"/><path d="M13 32V24q0-6 7-6h40q7 0 7 6v8z" fill="url(#paint-coral)" stroke="#b37c60"/><path d="M26 12v13m27-13v13" stroke="#677b75" stroke-width="5"/><path d="M22 41h36" stroke="#d4c4a4" stroke-width="2"/>',
    memory: '<path d="m21 9 28 1 12 13-2 46-41-2z" fill="url(#paint-cream)" stroke="#9a9a81"/><path d="m49 10-1 14 13-1z" fill="url(#paint-honey)" stroke="#aea181"/><path d="m27 32 23 1m-23 7 20 1m-20 7 23 1m-23 7 14 1" stroke="#9dafa0" stroke-width="2.6"/>'
  };
  const demoArt = new Map(Object.entries({
    "City Lanterns": "lantern", "Steve Rogers": "shield", "Peter Parker": "web",
    "James Rhodes": "armor", "Bruce Banner": "flask", "Sam Wilson": "wings",
    "Shuri": "panther", "Pepper Potts": "folio", "Happy Hogan": "crate",
    "Dana Ortiz": "book", "Luis Vega": "clinic", "Lantern Desk": "desk",
    "Field Kitchen": "pot", "Blue Hour Watering": "watering", "Roof Quiet Window": "roof",
    "Lift Quiet Window": "lift", "DUM-E Guest Demo": "robot"
  }));
  const semanticArt = [
    [/\b(reforestation|biochar)\b/i,"leaf"], [/\b(ocr|intercom)\b/i,"desk"],
    [/\b(venture[s]?|investor[s]?)\b/i,"coins"], [/\b(consulting|founder syncs)\b/i,"folio"],
    [/\b(lanterns?|lamps?)\b/i, "lantern"], [/\b(kitchen|cooking)\b/i, "pot"],
    [/\b(watering|irrigation)\b/i, "watering"], [/\b(roof|garden)\b/i, "roof"],
    [/\b(insurance|warranty|claims)\b/i, "umbrella"], [/\b(cad|drafting|manufacturing|fabrication|factory|drawings?)\b/i, "drafting"],
    [/\b(robot|robotics|ai|agents?)\b/i, "robot"], [/\b(lift|elevator)\b/i, "lift"],
    [/\b(library|books?|reading|teaching)\b/i, "book"], [/\b(clinic|hospital|healthcare|medical)\b/i, "clinic"],
    [/\b(software|developer|coding|code|website|api)\b/i, "terminal"],
    [/\b(financ(?:e|ing)|funding|fundrais(?:e|ing)|budgets?|invest(?:ors?|ments?)|accounting)\b/i, "coins"],
    [/\b(climate|carbon|biochar|forest|forestry|agriculture|conservation)\b/i, "leaf"],
    [/\b(design|studio|illustration|art)\b/i, "studio"],
    [/\b(laboratory|chemistry)\b/i, "flask"], [/\b(logistics|shipping|warehous(?:e|ing)|inventory)\b/i, "crate"]
  ];
  const tints = ["#f8efda", "#ebedf6", "#f7e9df", "#e6efec", "#f0eaf4", "#eaf0df"];
  const colors = ["#d5b16e", "#929cc0", "#d29d85", "#86b4a9", "#aa99b6", "#9daa84"];
  const defs = document.getElementById("symbols");
  const gradients = Object.entries(pigments).map(([name, stops]) =>
    '<radialGradient id="paint-' + name + '" cx="28%" cy="18%" r="95%"><stop stop-color="' +
    stops[0] + '"/><stop offset=".55" stop-color="' + stops[1] + '"/><stop offset="1" stop-color="' +
    stops[2] + '"/></radialGradient>'
  );
  const illustrations = Object.entries(symbols).map(([name, body]) =>
    '<symbol id="art-' + name + '" viewBox="0 0 80 80"><ellipse cx="40" cy="70" rx="21" ry="3.2" fill="#405742" opacity=".13"/><g fill="none" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">' +
    body + '</g></symbol>'
  );
  const uiSymbols = Object.entries(controls).map(([name, body]) =>
    '<symbol id="ui-' + name + '" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round">' +
    body + '</g></symbol>'
  );
  defs.innerHTML = gradients.concat(illustrations, uiSymbols).join("");

  function objectEmblem(label) {
    return semanticArt.find(([pattern]) => pattern.test(label))?.[1];
  }
  function contextBadge(node) {
    // Count a motif at most once per source, even if its project name and topic agree.
    const votes = new Map();
    for (const {note} of node.entries) {
      const labels = note.evidence.filter(item => item.node.kind === "project").map(item => item.node.name);
      labels.push(note.topic.replaceAll("-", " "));
      const counted = new Set();
      for (const label of labels) {
        const glyph = objectEmblem(label);
        if (!glyph || counted.has(glyph)) continue;
        counted.add(glyph);
        if (!votes.has(glyph)) votes.set(glyph, {glyph, label, count: 0});
        votes.get(glyph).count++;
      }
    }
    return [...votes.values()].sort((a, b) => b.count - a.count)[0];
  }
  function decorate(node, demo) {
    let hash = 0;
    for (const ch of node.id) hash = (Math.imul(hash, 31) + ch.charCodeAt(0)) >>> 0;
    const index = hash % tints.length;
    const custom = demo ? demoArt.get(node.name) : null;
    const semantic = ["project", "topic"].includes(node.kind) && objectEmblem(node.name);
    node.glyph = custom || semantic || node.kind;
    node.tint = tints[index];
    node.color = colors[index];
    node.initials = "";
    if (!custom && !semantic && node.kind !== "memory") {
      const shortName = (node.groupedReference || node.name).replace(/\s*\(\d{4}-\d{2}-\d{2}[^)]*\)\s*$/u, "").trim() || node.name;
      const words = shortName.split(/\s+/u);
      const first = Array.from(words[0]);
      const initials = words.length > 1 ? [first[0], Array.from(words.at(-1))[0]] : first.slice(0, 2);
      node.initials = initials.join("").toLocaleUpperCase();
      if (node.kind === "event") {
        const date = node.name.match(/\b\d{4}-\d{2}-(\d{2})\b/)?.[1];
        if (date) node.initials = String(Number(date));
      }
      const nameGlyph = ["company","event"].includes(node.kind) && objectEmblem(node.name);
      node.badge = nameGlyph ? {glyph: nameGlyph, label: node.name} : contextBadge(node);
    }
  }
  function drawing(id, viewBox, cls) {
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", viewBox);
    svg.setAttribute("class", cls);
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(ns, "use");
    use.setAttribute("href", "#" + id);
    svg.append(use);
    return svg;
  }
  // The sprite is packaged locally. Initials identify people without inventing portraits.
  const objects = ["drafting","robot","leaf","book","terminal","folio","studio","desk",
    "topic","folder","company","project","event","location","compass","reward"];
  function miniature(glyph) {
    const index = Math.max(0, objects.indexOf(glyph));
    const art = document.createElement("span");
    art.className = "art miniature";
    art.dataset.glyph = glyph;
    art.setAttribute("aria-hidden","true");
    art.style.backgroundPosition = (index % 4 * 100 / 3) + "% " + (Math.floor(index / 4) * 100 / 3) + "%";
    return art;
  }
  function topicArt(topic) {
    const glyph = snapshot.archive?.icons?.[topic] || objectEmblem(topic.replaceAll("-", " "));
    return miniature(objects.includes(glyph) ? glyph : "folder");
  }
  function artwork(node) {
    if (document.documentElement.classList.contains("imprint-app")) {
      if (node.kind === "event") {
        const date=node.name.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] || node.entries?.[0]?.note.date;
        if (date && !isNaN(Date.parse(date))) {
          const calendar=document.createElement("span");
          calendar.className="art day-tile";
          const [day,month]=dateLabel(date).split(" ");
          calendar.append(element("small","",month),element("span","",day));
          calendar.setAttribute("aria-label",dateLabel(date));
          return calendar;
        }
      }
      if (node.kind === "person" && node.initials) {
        const art = document.createElement("span");
        art.className = "art monogram";
        art.setAttribute("aria-hidden","true");
        art.style.setProperty("--tint", node.color);
        art.textContent = node.initials;
        if (objects.includes(node.badge?.glyph)) art.append(miniature(node.badge.glyph));
        return art;
      }
      const glyph = node.kind === "memory" ? "book" :
        node.kind === "company" && objects.includes(node.badge?.glyph) ? node.badge.glyph : node.glyph;
      if (objects.includes(glyph)) return miniature(glyph);
    }
    const svg = drawing("art-" + node.glyph, "0 0 80 80", "art");
    svg.style.setProperty("--token-color", node.color);
    if (node.initials) {
      const text = document.createElementNS(ns, "text");
      const ys = {person: 38, company: 55, project: 60, topic: 54, event: 58};
      text.setAttribute("x", "40");
      text.setAttribute("y", ys[node.kind] || 50);
      text.setAttribute("text-anchor", "middle");
      text.setAttribute("font-size", "16");
      text.setAttribute("font-weight", "750");
      text.setAttribute("fill", "#263b35");
      text.textContent = node.initials;
      svg.append(text);
    }
    if (node.badge) {
      const plate = document.createElementNS(ns, "circle");
      plate.setAttribute("cx", "62");
      plate.setAttribute("cy", "56");
      plate.setAttribute("r", "16");
      plate.setAttribute("fill", "#fff9e9");
      plate.setAttribute("stroke", "#a6b3a1");
      const badge = document.createElementNS(ns, "use");
      for (const [key, value] of Object.entries({href: "#art-" + node.badge.glyph, x: 46, y: 40, width: 32, height: 32})) {
        badge.setAttribute(key, value);
      }
      svg.append(plate, badge);
    }
    return svg;
  }
  return { decorate, artwork, miniature, topicArt, icon: name => drawing("ui-" + name, "0 0 24 24", "icon") };
})();
