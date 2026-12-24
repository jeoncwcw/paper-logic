// The library is bundled HTML. The reading window never has a native message handler.
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

static BOOL IsPreview(void) {
    return [NSBundle.mainBundle.infoDictionary[@"PaperLogicPreview"] boolValue];
}

static BOOL OfflineTrial(void) {
    return IsPreview() && ![NSBundle.mainBundle.infoDictionary[@"PaperLogicConnectedPreview"] boolValue];
}

// Only explicit clicks on local thread links or our fixed ID-only draft.
static BOOL CodexDestination(NSURL *url) {
    if (![url.scheme isEqual:@"codex"] || ![url.host isEqual:@"threads"] ||
        url.port || url.user || url.password || url.fragment) return NO;
    if ([url.path isEqual:@"/new"] && !url.query) return YES;
    if (!url.query) return [[NSPredicate predicateWithFormat:@"SELF MATCHES %@",
        @"/[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}[a-fA-F0-9]{12}"] evaluateWithObject:url.path];
    NSArray<NSURLQueryItem *> *items=[NSURLComponents componentsWithURL:url resolvingAgainstBaseURL:NO].queryItems;
    NSString *skill=IsPreview() && !OfflineTrial() ? @"paper-logic-preview" : @"paper-logic";
    return [url.path isEqual:@"/new"] && items.count==1 && [items.firstObject.name isEqual:@"prompt"] &&
        [[NSPredicate predicateWithFormat:@"SELF MATCHES %@",
          [NSString stringWithFormat:@"[$]%@ Continue saved conversation [a-f0-9]{16} [a-zA-Z0-9][a-zA-Z0-9_-]{3,95} --through [a-zA-Z0-9][a-zA-Z0-9_-]{3,95}",skill]]
          evaluateWithObject:items.firstObject.value];
}

@interface Reader : NSObject <NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate,
                              WKDownloadDelegate, WKScriptMessageHandler>
@property NSWindow *window;
@property WKWebView *home, *web;
@property NSURL *index, *reader, *report;
@property NSString *folder, *pending, *chosen;
@property NSDictionary *readingID, *reopen;
@property NSDictionary *analysisCommand, *analysisProgress, *manuscript;
@property NSTimeInterval lastRecovery, focusUntil;
@property NSTask *job, *login, *visit;
@property BOOL cancelled, checking, openingBrowser;
@end

@implementation Reader
- (void)confirm:(NSString *)action warning:(NSString *)warning then:(void (^)(BOOL))done {
    NSAlert *alert=[NSAlert new];
    alert.messageText=action;
    alert.informativeText=warning;
    [alert addButtonWithTitle:@"Stay Here"];
    [alert addButtonWithTitle:@"Leave Anyway"];
    [alert beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse result){
        done(result==NSAlertSecondButtonReturn);
    }];
}
// Flush pending edits on all user-initiated exits. Automatic recovery runs
// only when the former WebKit page is no longer available.
- (void)checkBefore:(NSString *)action then:(void (^)(BOOL))done {
    if (self.checking) { done(NO); return; }
    WKWebView *page=self.web;
    if (!page && !self.job) { done(YES); return; }
    self.checking=YES;
    void (^finish)(BOOL)=^(BOOL leave){
        self.checking=NO;
        done(leave && (!page || self.web==page));
    };
    if (!page) {
        [self confirm:action warning:@"A paper is still opening. Quitting may interrupt the analysis." then:finish];
        return;
    }
    [page callAsyncJavaScript:@"return window.readingWarning?.() ?? ''" arguments:@{} inFrame:nil
        inContentWorld:WKContentWorld.pageWorld completionHandler:^(id value,NSError *error){
            if (page!=self.web) { finish(NO); return; }
            if (error || ![value isKindOfClass:NSString.class])
                value=@"Paper Logic could not confirm that your notes were saved. Check Notes before leaving.";
            if ([value length]) [self confirm:action warning:value then:finish];
            else finish(YES);
        }];
}
- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)app {
    if (self.checking) return NSTerminateCancel;
    if (!self.web && !self.job) return NSTerminateNow;
    [self checkBefore:@"Quit Paper Logic?" then:^(BOOL leave){
        if (leave && self.web && self.analysisCommand) {
            [self confirm:@"Stop the analysis and quit?" warning:@"The saved map and completed paragraphs will remain available."
                    then:^(BOOL stop){ [app replyToApplicationShouldTerminate:stop]; }];
        } else [app replyToApplicationShouldTerminate:leave];
    }];
    return NSTerminateLater;
}
- (BOOL)windowShouldClose:(NSWindow *)window {
    if (!self.web && !self.job) return YES;
    [NSApp terminate:self];
    return NO;
}
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app { return YES; }
- (void)applicationWillTerminate:(NSNotification *)note {
    if (self.job.running) [self.job terminate];
    if (self.login.running) [self.login terminate];
}
- (void)showPaper:(id)sender {
    if (self.report) [NSWorkspace.sharedWorkspace activateFileViewerSelectingURLs:@[self.report]];
    else if (self.folder) [NSWorkspace.sharedWorkspace openURL:[NSURL fileURLWithPath:self.folder isDirectory:YES]];
}
- (void)showNotes:(id)sender {
    [self.web evaluateJavaScript:@"location.hash='notes'" completionHandler:nil];
}
- (BOOL)validateMenuItem:(NSMenuItem *)item {
    if (item.action==@selector(browserOptions:)) return self.web && !self.web.loading;
    return YES;
}
- (void)browserOptions:(id)sender {
    [self.web evaluateJavaScript:@"window.browserOptions ? window.browserOptions() : document.getElementById('storage')?.click()" completionHandler:nil];
}
- (void)openReadingURL:(NSURL *)url {
    if (![NSWorkspace.sharedWorkspace openURL:url]) {
        NSAlert *alert=[NSAlert new];
        alert.messageText=@"Could not open the default browser.";
        alert.informativeText=@"Your notes are still here. Try opening this paper from the browser library.";
        [alert beginSheetModalForWindow:self.window completionHandler:nil];
    }
}
- (void)showLibrary:(id)sender {
    if (!self.web || (self.job && !self.analysisCommand)) return;
    if (!sender) { [self leaveReaderFor:nil]; return; }
    BOOL home=[sender isEqual:@"home"];
    [self checkBefore:home ? @"Return home?" : @"Return to the library?" then:^(BOOL leave){
        if (leave) [self leaveReaderFor:home ? @"home" : @"shelf"];
    }];
}
- (void)leaveReaderFor:(NSString *)route {
    if (!self.web || (self.job && !self.analysisCommand)) return;
    self.web.navigationDelegate=nil;
    [self.web removeFromSuperview];
    self.web=nil;
    self.readingID=nil;
    self.report=self.reader=nil;
    self.window.title=IsPreview() ? @"Paper Logic Preview" : @"Paper Logic";
    self.home.hidden=NO;
    [self.window makeFirstResponder:self.home];
    self.folder=nil;
    NSString *js=[route isEqual:@"home"] ? @"window.returnToLibrary('home')" :
                 [route isEqual:@"shelf"] ? @"window.returnToLibrary('shelf')" : @"window.returnToLibrary()";
    [self.home evaluateJavaScript:js completionHandler:^(id value,NSError *error){
        if (error && !self.web) [self.home loadFileURL:self.index allowingReadAccessToURL:self.index.URLByDeletingLastPathComponent];
    }];
}
- (void)reopenPaper:(id)sender {
    if (!self.web || (self.job && !self.analysisCommand)) return;
    // Resolve a saved edition through the library, even if the previous local server has stopped.
    NSTimeInterval now=NSProcessInfo.processInfo.systemUptime;
    if (sender) {
        [self checkBefore:@"Reopen this paper?" then:^(BOOL leave){
            if (!leave) return;
            self.reopen=self.readingID;
            self.lastRecovery=NSProcessInfo.processInfo.systemUptime;
            self.focusUntil=self.lastRecovery+4;
            [self showLibrary:nil];
        }];
        return;
    }
    if (now-self.lastRecovery>15) self.reopen=self.readingID;
    self.focusUntil=0;
    self.lastRecovery=now;
    [self showLibrary:nil];
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web {
    if (web==self.web) [self reopenPaper:nil];
    else if (web==self.home && !self.web) [web loadFileURL:self.index allowingReadAccessToURL:self.index.URLByDeletingLastPathComponent];
}
- (void)applicationDidBecomeActive:(NSNotification *)note {
    WKWebView *web=self.web;
    if (!web && !self.home.loading && !self.job)
        [self.home evaluateJavaScript:@"window.checkLibrary?.()" completionHandler:nil];
    if (!web.URL || web.loading) return;
    // WebKit may suppress DOM focus events when a background window is restored.
    [web evaluateJavaScript:@"dispatchEvent(new Event('paper-activated'));!!document.getElementById('paper')" completionHandler:^(id ready,NSError *error){
        if (self.web==web && !web.loading && ![ready boolValue]) [self reopenPaper:nil];
    }];
}
- (void)menus {
    NSMenu *bar=[NSMenu new];
    NSString *name=IsPreview() ? @"Paper Logic Preview" : @"Paper Logic";
    NSArray *entries=@[
        @[name, @[[@"About " stringByAppendingString:name],@"orderFrontStandardAboutPanel:",@""],
          @[[@"Hide " stringByAppendingString:name],@"hide:",@"h"], @[[@"Quit " stringByAppendingString:name],@"terminate:",@"q"]],
        @[@"File", @[@"Open…",@"chooseFile:",@"o"], @[@"Library",@"showLibrary:",@"l"],
          @[@"Reopen Reading",@"reopenPaper:",@"r"],
          @[@"Open in Browser…",@"browserOptions:",@""],
          @[@"Notes",@"showNotes:",@"n"], @[@"Show in Finder",@"showPaper:",@"F"],
          @[@"Close",@"performClose:",@"w"]],
        @[@"Edit", @[@"Undo",@"undo:",@"z"], @[@"Redo",@"redo:",@"Z"], @[@"Cut",@"cut:",@"x"],
          @[@"Copy",@"copy:",@"c"], @[@"Paste",@"paste:",@"v"], @[@"Select All",@"selectAll:",@"a"]],
        @[@"Window", @[@"Minimize",@"performMiniaturize:",@"m"], @[@"Zoom",@"performZoom:",@""]]
    ];
    for (NSArray *row in entries) {
        NSMenu *menu=[[NSMenu alloc] initWithTitle:row[0]];
        [bar addItemWithTitle:row[0] action:NULL keyEquivalent:@""].submenu=menu;
        for (NSUInteger i=1;i<row.count;i++) {
            NSArray *item=row[i];
            [menu addItemWithTitle:item[0] action:NSSelectorFromString(item[1]) keyEquivalent:item[2]];
        }
    }
    NSApp.mainMenu=bar;
}
- (WKWebViewConfiguration *)viewConfiguration {
    return [WKWebViewConfiguration new];
}
- (void)applicationDidFinishLaunching:(NSNotification *)note {
    [self menus];
    self.index=[NSBundle.mainBundle.resourceURL URLByAppendingPathComponent:@"macos/library.html"];
    NSSize area=NSScreen.mainScreen.visibleFrame.size;
    NSRect bounds=NSMakeRect(0,0,MIN(1450,area.width-58),MIN(960,area.height-88));
    self.window=[[NSWindow alloc] initWithContentRect:bounds styleMask:NSWindowStyleMaskTitled |
        NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable
        backing:NSBackingStoreBuffered defer:NO];
    self.window.title=IsPreview() ? @"Paper Logic Preview" : @"Paper Logic";
    self.window.minSize=NSMakeSize(480,510);
    self.window.releasedWhenClosed=NO;
    self.window.delegate=self;
    self.window.tabbingMode=NSWindowTabbingModeDisallowed;
    [self.window center];
    [self.window setFrameAutosaveName:IsPreview() ? @"Paper Logic Preview" : @"Paper Logic Library"];
    WKWebViewConfiguration *config=[self viewConfiguration];
    [config.userContentController addScriptMessageHandler:self name:@"library"];
    self.home=[[WKWebView alloc] initWithFrame:self.window.contentView.bounds configuration:config];
    self.home.navigationDelegate=self;
    self.home.autoresizingMask=NSViewWidthSizable | NSViewHeightSizable;
    [self.window.contentView addSubview:self.home];
    [self.home loadFileURL:self.index allowingReadAccessToURL:self.index.URLByDeletingLastPathComponent];
    [self focusWindow];
}
- (void)focusWindow {
    if (@available(macOS 14.0,*)) [NSApp activate];
    else [NSApp activateIgnoringOtherApps:YES];
    [self.window makeKeyAndOrderFront:nil];
}
- (void)webView:(WKWebView *)web didFinishNavigation:(WKNavigation *)navigation {
    // A background WebKit view can defer its first paint until the window comes forward.
    if (web!=self.web || self.window.miniaturized) return;
    if (self.window.keyWindow || self.focusUntil>NSProcessInfo.processInfo.systemUptime) {
        [self focusWindow];
        [self.window makeFirstResponder:web];
    }
    self.focusUntil=0;
}
- (void)send:(NSDictionary *)data {
    [self.home callAsyncJavaScript:@"window.receive(data)" arguments:@{@"data":data}
        inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:nil];
}
- (void)deliverFile {
    if (!self.folder || !self.pending || self.job) return;
    self.chosen=self.pending;
    self.pending=nil;
    [self send:@{@"event":@"file",@"file":self.chosen}];
}
- (void)openPath:(NSString *)path then:(void (^)(BOOL))done {
    [self checkBefore:@"Open another paper?" then:^(BOOL leave){
        if (leave) {
            self.pending=path;
            [self showLibrary:nil];
            [self deliverFile];
        }
        if (done) done(leave);
    }];
}
- (void)application:(NSApplication *)application openFiles:(NSArray<NSString *> *)files {
    if (!files.count || self.job) {
        NSBeep();
        [application replyToOpenOrPrint:NSApplicationDelegateReplyCancel];
        return;
    }
    [self openPath:files.firstObject then:^(BOOL opened){
        [application replyToOpenOrPrint:opened ? NSApplicationDelegateReplySuccess : NSApplicationDelegateReplyCancel];
    }];
}
- (void)chooseFile:(id)sender {
    if (self.job) return;
    NSOpenPanel *panel=NSOpenPanel.openPanel;
    panel.allowedContentTypes=OfflineTrial() ? @[UTTypeHTML,[UTType typeWithFilenameExtension:@"paperlogic"]] :
                                @[UTTypePDF,UTTypeZIP,UTTypeHTML,[UTType typeWithFilenameExtension:@"tex"],
                                [UTType typeWithFilenameExtension:@"paperlogic"]];
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse r){
        if (r!=NSModalResponseOK) return;
        [self openPath:panel.URL.path then:nil];
    }];
}
- (void)folderPanel {
    NSOpenPanel *panel=NSOpenPanel.openPanel;
    panel.canChooseDirectories=YES;
    panel.canChooseFiles=NO;
    panel.canCreateDirectories=YES;
    panel.prompt=@"Use this folder";
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse r){
        if (r==NSModalResponseOK) [self run:@{@"op":@"choose",@"folder":panel.URL.path}];
    }];
}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)m {
    if (m.webView!=self.home || self.web || !m.frameInfo.isMainFrame ||
        ![self.home.URL.path isEqual:self.index.path] || ![m.body isKindOfClass:NSDictionary.class]) return;
    NSDictionary *req=m.body;
    NSString *op=req[@"op"];
    if (OfflineTrial() && ![@[@"cancel",@"chooseFile",@"library",@"read",@"accounts",@"collection",@"findNotes",@"showFolder"] containsObject:op]) return;
    if ([op isEqual:@"cancel"]) {
        self.cancelled=YES;
        if (self.job.running) [self.job terminate];
    } else if ([op isEqual:@"chooseFile"]) [self chooseFile:nil];
    else if ([op isEqual:@"inspect"] && [self.chosen.pathExtension.lowercaseString isEqual:@"pdf"])
        [NSWorkspace.sharedWorkspace openURL:[NSURL fileURLWithPath:self.chosen]];
    else if ([op isEqual:@"chooseFolder"] && !self.job) [self folderPanel];
    else if ([op isEqual:@"showFolder"]) [self showPaper:nil];
    else if ([op isEqual:@"guide"]) {
        NSString *guide=[req[@"agent"] isEqual:@"claude"] ?
            @"https://code.claude.com/docs/en/setup" : @"https://developers.openai.com/codex/cli/";
        [NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:guide]];
    } else if ([@[@"library",@"read",@"visit",@"useDefault",@"accounts",@"login",@"model",@"preference",@"collection",@"trash",@"findNotes",@"printed"] containsObject:op]) {
        if (req[@"file"] && ![req[@"file"] isEqual:self.chosen]) return;
        [self run:req];
    }
}
- (void)accept:(NSDictionary *)answer {
    if ([answer[@"state"] isEqual:@"configured"]) self.folder=answer[@"folder"];
    if (self.analysisCommand && [answer[@"state"] isEqual:@"configured"]) {
        NSMutableDictionary *restored=answer.mutableCopy;
        restored[@"activity"]=@{@"command":self.analysisCommand,@"progress":self.analysisProgress ?: @{},
                                 @"manuscript":self.manuscript ?: @{}};
        answer=restored;
    }
    if (self.reopen && [@[@"configured",@"setup",@"unavailable",@"error"] containsObject:answer[@"state"]]) {
        if (self.folder && !self.pending) {
            NSMutableDictionary *restored=answer.mutableCopy;
            restored[@"reopen"]=self.reopen;
            answer=restored;
        }
        self.reopen=nil;
    }
    if ([answer[@"state"] isEqual:@"verify"]) self.chosen=answer[@"file"];
    if (![answer[@"state"] isEqual:@"reader"]) {
        [self send:answer];
        [self deliverFile];
        return;
    }
    NSURL *url=[NSURL URLWithString:answer[@"url"]];
    if (![url.scheme isEqual:@"http"] || ![url.host isEqual:@"127.0.0.1"] || !url.port ||
        ![url.path hasPrefix:@"/read/"] || url.user || url.password) {
        [self send:@{@"state":@"error",@"message":@"Could not connect to the local reader."}];
        return;
    }
    self.report=[NSURL fileURLWithPath:answer[@"report"]];
    self.readingID=@{@"id":answer[@"id"],@"key":answer[@"key"]};
    self.reader=url;
    self.web=[[WKWebView alloc] initWithFrame:self.window.contentView.bounds configuration:[self viewConfiguration]];
    self.web.autoresizingMask=NSViewWidthSizable | NSViewHeightSizable;
    self.web.navigationDelegate=self;
    self.web.UIDelegate=self;
    self.window.title=IsPreview() ? [@"Preview   /   " stringByAppendingString:answer[@"title"]] : answer[@"title"];
    [self.window.contentView addSubview:self.web];
    self.home.hidden=YES;
    [self.window makeFirstResponder:self.web];
    NSURLComponents *page=[NSURLComponents componentsWithURL:url resolvingAgainstBaseURL:NO];
    page.query=@"desktop=1";
    if (self.analysisCommand) page.fragment=[@"during-analysis/" stringByAppendingString:answer[@"fragment"] ?: @""];
    else if ([answer[@"fragment"] length]) page.fragment=answer[@"fragment"];
    [self.web loadRequest:[NSURLRequest requestWithURL:page.URL]];
}
- (void)run:(NSDictionary *)request {
    NSString *op=request[@"op"];
    BOOL browser=[op isEqual:@"browser"];
    BOOL reading=[op isEqual:@"read"],login=[op isEqual:@"login"];
    BOOL visit=[op isEqual:@"visit"],analyzing=reading && request[@"depth"]!=nil;
    if ((reading && self.job) || (login && self.login) || (visit && self.visit)) return;
    if (reading && !request[@"recover"]) self.focusUntil=request[@"analyze"] ? 0 : NSProcessInfo.processInfo.systemUptime+4;
    NSTask *task=[NSTask new];
    NSString *root=NSBundle.mainBundle.resourcePath;
    BOOL local=[NSBundle.mainBundle.infoDictionary[@"PaperLogicLocalBuild"] boolValue];
    if (IsPreview() && !OfflineTrial()) {
        NSMutableDictionary *env=NSProcessInfo.processInfo.environment.mutableCopy;
        [env removeObjectsForKeys:@[@"PAPER_LOGIC_HOME",@"PAPER_LOGIC_TRIAL"]];
        env[@"PAPER_LOGIC_PREVIEW"]=@"1";
        task.environment=env;
    } else if (OfflineTrial()) {
        // Foundation can shorten /private/tmp to /tmp. The isolated engine
        // requires the physical directory and a matching trial marker.
        char resolved[PATH_MAX];
        NSURL *profile=NSBundle.mainBundle.bundleURL.URLByDeletingLastPathComponent;
        if (!realpath(profile.fileSystemRepresentation,resolved)) {
            [self send:@{@"state":@"error",@"message":@"Open the preview in its original trial folder."}];
            return;
        }
        NSString *folder=[NSFileManager.defaultManager stringWithFileSystemRepresentation:resolved length:strlen(resolved)];
        task.environment=@{@"PAPER_LOGIC_TRIAL":folder,@"HOME":[folder stringByAppendingPathComponent:@"Home"],
            @"PATH":@"/usr/bin:/bin",@"LC_CTYPE":@"UTF-8"};
    }
    task.executableURL=[NSURL fileURLWithPath:local ? @"/usr/bin/python3" :
        [root stringByAppendingPathComponent:@"python/bin/python3.11"]];
    task.arguments=@[@"-I",@"-S",@"-B",[root stringByAppendingPathComponent:@"macos/engine.py"]];
    task.currentDirectoryURL=[NSURL fileURLWithPath:@"/"];
    NSPipe *input=[NSPipe pipe], *output=[NSPipe pipe];
    task.standardInput=input;
    task.standardOutput=output;
    task.standardError=NSFileHandle.fileHandleWithNullDevice;
    if (![task launchAndReturnError:nil]) {
        [self send:@{@"state":@"error",@"message":@"Could not start the local engine. Reinstall Paper Logic."}];
        return;
    }
    if (reading) { self.job=task; self.cancelled=NO; }
    if (analyzing) self.analysisCommand=request;
    if (visit) self.visit=task;
    if (browser) self.openingBrowser=YES;
    if (login) self.login=task;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),^{
        [input.fileHandleForWriting writeData:[NSJSONSerialization dataWithJSONObject:request options:0 error:nil] error:nil];
        [input.fileHandleForWriting closeFile];
        NSMutableData *buffer=[NSMutableData data];
        NSData *chunk, *newline=[@"\n" dataUsingEncoding:NSUTF8StringEncoding];
        NSDictionary *result=nil;
        while ((chunk=output.fileHandleForReading.availableData).length) @autoreleasepool {
            [buffer appendData:chunk];
            while (buffer.length) {
                NSRange line=[buffer rangeOfData:newline options:0 range:NSMakeRange(0,buffer.length)];
                if (line.location==NSNotFound) break;
                NSData *raw=[buffer subdataWithRange:NSMakeRange(0,line.location)];
                [buffer replaceBytesInRange:NSMakeRange(0,line.location+1) withBytes:NULL length:0];
                NSDictionary *event=[NSJSONSerialization JSONObjectWithData:raw options:0 error:nil];
                if (![event isKindOfClass:NSDictionary.class]) continue;
                if ([event[@"event"] isEqual:@"result"]) result=event;
                else if ([event[@"event"] isEqual:@"progress"])
                    dispatch_async(dispatch_get_main_queue(),^{
                        if (analyzing) {
                            self.analysisProgress=event;
                            if (event[@"manuscript"]) self.manuscript=event[@"manuscript"];
                        }
                        [self send:event];
                    });
            }
        }
        [task waitUntilExit];
        dispatch_async(dispatch_get_main_queue(),^{
            if (browser) {
                self.openingBrowser=NO;
                if (![self.report.path isEqual:request[@"report"]] || !self.web) return;
                // Only the native app knows both addresses. The browser visits
                // the library first so the paper can return via its own history.
                NSString *root=result[@"url"], *key=result[@"saved"], *step=request[@"position"];
                if ([root isKindOfClass:NSString.class] && [key isKindOfClass:NSString.class] &&
                    [[NSPredicate predicateWithFormat:@"SELF MATCHES %@",@"http://127[.]0[.]0[.]1:[0-9]{4,5}/[a-zA-Z0-9_-]{43}/"] evaluateWithObject:root] &&
                    [[NSPredicate predicateWithFormat:@"SELF MATCHES %@",@"[a-f0-9]{32}"] evaluateWithObject:key]) {
                    [self openReadingURL:[NSURL URLWithString:[NSString stringWithFormat:@"%@#saved/%@/%@",root,key,step]]];
                } else {
                    // Older foreground libraries can still share the notebook.
                    NSURLComponents *page=[NSURLComponents componentsWithURL:self.reader resolvingAgainstBaseURL:NO];
                    page.query=@"library=1";
                    page.fragment=step;
                    [self openReadingURL:page.URL];
                }
                return;
            }
            if (reading) self.job=nil;
            if (visit) self.visit=nil;
            if (analyzing) self.analysisCommand=self.analysisProgress=self.manuscript=nil;
            if (login) self.login=nil;
            if (reading && self.cancelled) [self send:@{@"state":@"cancelled",@"analysis":@(analyzing)}];
            else [self accept:result ?: @{@"state":@"error",@"message":@"The local engine stopped. Reopen the paper to continue."}];
        });
    });
}
- (void)webView:(WKWebView *)web didFailProvisionalNavigation:(WKNavigation *)nav withError:(NSError *)error {
    if (error.code==NSURLErrorCancelled) return;
    [self showLibrary:nil];
    NSAlert *alert=[NSAlert new];
    alert.messageText=@"Could not open the reader";
    alert.informativeText=error.localizedDescription;
    [alert beginSheetModalForWindow:self.window completionHandler:nil];
}
- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action
        decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    NSURL *url=action.request.URL;
    if (web==self.web && action.shouldPerformDownload && [url.scheme isEqual:@"blob"]) {
        decide(WKNavigationActionPolicyDownload); return;
    }
    if ((web==self.home && url.isFileURL && [url.path isEqual:self.index.path]) ||
        (web==self.web && [url.host isEqual:self.reader.host] && [url.port isEqual:self.reader.port] &&
         [url.path isEqual:self.reader.path] && [url.scheme isEqual:self.reader.scheme])) {
        decide(WKNavigationActionPolicyAllow); return;
    }
    decide(WKNavigationActionPolicyCancel);
    if (web!=self.web || action.navigationType!=WKNavigationTypeLinkActivated || !action.sourceFrame.isMainFrame) return;
    if ([url.absoluteString isEqual:@"paper-logic://home"]) [self showLibrary:@"home"];
    else if ([url.absoluteString isEqual:@"paper-logic://library"]) [self showLibrary:self];
    else if (self.reader && [[NSPredicate predicateWithFormat:@"SELF MATCHES %@",
              @"paper-logic://browser/[a-zA-Z0-9][a-zA-Z0-9_/:-]{0,511}"] evaluateWithObject:url.absoluteString]) {
        // A paper can supply a position, never a destination, query or commands.
        if (!self.openingBrowser && self.report && self.readingID[@"id"])
            [self run:@{@"op":@"browser",@"id":self.readingID[@"id"],@"report":self.report.path,
                        @"position":[url.path substringFromIndex:1]}];
    }
    else if (OfflineTrial()) return;
    else if (CodexDestination(url)) {
        if (![NSWorkspace.sharedWorkspace openURL:url])
            [web evaluateJavaScript:@"dispatchEvent(new Event('codex-unavailable'))" completionHandler:nil];
    } else if ([@[@"https",@"http"] containsObject:url.scheme]) [NSWorkspace.sharedWorkspace openURL:url];
}
- (void)webView:(WKWebView *)web navigationAction:(WKNavigationAction *)action didBecomeDownload:(WKDownload *)download {
    download.delegate=self;
}
- (void)download:(WKDownload *)download decideDestinationUsingResponse:(NSURLResponse *)response
        suggestedFilename:(NSString *)filename completionHandler:(void (^)(NSURL *))finish {
    NSSavePanel *panel=NSSavePanel.savePanel;
    panel.nameFieldStringValue=filename.lastPathComponent;
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse r){
        finish(r==NSModalResponseOK ? panel.URL : nil);
    }];
}
- (void)webView:(WKWebView *)web runOpenPanelWithParameters:(WKOpenPanelParameters *)parameters
        initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSArray<NSURL *> *))finish {
    NSOpenPanel *panel=NSOpenPanel.openPanel;
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse r){
        finish(r==NSModalResponseOK ? panel.URLs : nil);
    }];
}
@end

int main(void) {
    @autoreleasepool {
        NSApplication *app=NSApplication.sharedApplication;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        Reader *reader=[Reader new];
        app.delegate=reader;
        [app run];
    }
    return 0;
}
