#import <Foundation/Foundation.h>
#import <LocalAuthentication/LocalAuthentication.h>

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        LAContext *context = [LAContext new];
        if (argc != 2 || ![context canEvaluatePolicy:LAPolicyDeviceOwnerAuthentication error:nil]) return 2;
        NSString *code = [NSString stringWithUTF8String:argv[1]];
        if ([code isEqualToString:@"check"]) return 0;
        if (code.length != 6 || strspn(argv[1], "0123456789") != 6) return 2;
        NSString *reason = [@"Open your private Imprint workspace in the browser showing " stringByAppendingString:code];
        [context evaluatePolicy:LAPolicyDeviceOwnerAuthentication localizedReason:reason
                         reply:^(BOOL success, NSError *error) { exit(success ? 0 : 1); }];
        dispatch_main();
    }
}
