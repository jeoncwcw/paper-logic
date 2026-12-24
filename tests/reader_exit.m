// Test the native reader's exit paths with no window, provider or real notebook.
#define main PaperLogicAppEntry
#import "Reader.m"
#undef main
#include <assert.h>

@interface PageDouble : NSObject
@property(copy) void (^reply)(id,NSError *);
@end
@implementation PageDouble
- (void)callAsyncJavaScript:(NSString *)script arguments:(NSDictionary *)args inFrame:(WKFrameInfo *)frame
    inContentWorld:(WKContentWorld *)world completionHandler:(void (^)(id,NSError *))done {
    assert([script containsString:@"readingWarning"]);
    self.reply=done;
}
@end

@interface AppDouble : NSObject
@property int decision;
@end
@implementation AppDouble
- (void)replyToApplicationShouldTerminate:(BOOL)yes { self.decision=yes?1:-1; }
@end

@interface Probe : Reader
@property int left;
@property(copy) void (^choose)(BOOL);
@end
@implementation Probe
- (void)confirm:(NSString *)action warning:(NSString *)warning then:(void (^)(BOOL))done {
    assert(action.length && warning.length);
    self.choose=done;
}
- (void)showLibrary:(id)sender {
    if (sender) [super showLibrary:sender];
    else self.left++;
}
@end

int main(void) {
    @autoreleasepool {
        Probe *r=[Probe new];
        AppDouble *app=[AppDouble new];
        PageDouble *page=[PageDouble new];
        assert([r applicationShouldTerminate:(id)app]==NSTerminateNow);
        r.web=(id)page;
        r.readingID=@{@"key":@"reading"};
        [r showLibrary:r];
        assert(r.checking);
        [r openPath:@"other.pdf" then:^(BOOL ok){ assert(!ok); }];
        assert(!r.pending);
        page.reply(@"Waiting for a reply.",nil);
        assert([r applicationShouldTerminate:(id)app]==NSTerminateCancel);
        r.choose(NO);
        assert(!r.checking && r.left==0);
        [r reopenPaper:r];
        page.reply(nil,[NSError errorWithDomain:@"Test" code:1 userInfo:nil]);
        r.choose(NO);
        assert(!r.reopen && r.left==0);
        [r openPath:@"another.pdf" then:^(BOOL ok){ assert(!ok); }];
        page.reply(@"Unwritten note.",nil);r.choose(NO);
        assert(!r.pending && r.left==0);
        assert([r applicationShouldTerminate:(id)app]==NSTerminateLater);
        page.reply(@"Unwritten note.",nil);r.choose(NO);
        assert(app.decision==-1 && !r.checking);
        assert([r applicationShouldTerminate:(id)app]==NSTerminateLater);
        page.reply(@"",nil);
        assert(app.decision==1 && !r.checking);
        [r showLibrary:r];
        r.web=(id)[PageDouble new];page.reply(@"",nil);
        assert(!r.checking && r.left==0);
        r.web=(id)page;
        [r reopenPaper:r];page.reply(@"",nil);
        assert([r.reopen isEqual:r.readingID] && r.left==1);
        [r openPath:@"next.pdf" then:^(BOOL ok){assert(ok);}];
        page.reply(@"Unsaved note.",nil);r.choose(YES);
        assert([r.pending isEqual:@"next.pdf"] && r.left==2);
        [r showLibrary:r];page.reply(@"",nil);
        assert(r.left==3);
        r.web=nil;r.job=[NSTask new];
        assert([r applicationShouldTerminate:(id)app]==NSTerminateLater);
        r.choose(NO);assert(app.decision==-1);
        page.reply=nil;r.choose=nil;
        puts("Mac Library, Open, Reopen, Quit, user cancellation and stale callbacks passed.");
    }
    return 0;
}
