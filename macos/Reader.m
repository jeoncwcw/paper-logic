// The library is bundled HTML. The reading window never has a native message handler.
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

@interface Reader : NSObject <NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate,
                              WKDownloadDelegate, WKScriptMessageHandler>
@property NSWindow *window;
@property WKWebView *home, *web;
@property NSURL *index, *reader, *report;
@property NSString *folder, *pending, *chosen, *readingID, *reopen;
@property NSTimeInterval lastRecovery, focusUntil;
@property NSTask *job, *login;
@property NSTitlebarAccessoryViewController *back;
@property BOOL cancelled;
@end

@implementation Reader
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
- (void)showLibrary:(id)sender {
    if (!self.web || self.job) return;
    self.web.navigationDelegate=nil;
    [self.web removeFromSuperview];
    self.web=nil;
    self.readingID=nil;
    self.report=self.reader=nil;
    [self.window removeTitlebarAccessoryViewControllerAtIndex:0];
    self.window.title=@"Paper Logic";
    self.home.hidden=NO;
    [self.window makeFirstResponder:self.home];
    self.folder=nil;
    [self.home evaluateJavaScript:@"window.returnToLibrary()" completionHandler:^(id value,NSError *error){
        if (error && !self.web) [self.home loadFileURL:self.index allowingReadAccessToURL:self.index.URLByDeletingLastPathComponent];
    }];
}
- (void)reopenPaper:(id)sender {
    if (!self.web || self.job) return;
    // Resolve a saved edition through the library, even if the previous local server has stopped.
    NSTimeInterval now=NSProcessInfo.processInfo.systemUptime;
    if (sender || now-self.lastRecovery>15) self.reopen=self.readingID;
    self.focusUntil=sender ? now+4 : 0;
    self.lastRecovery=now;
    [self showLibrary:nil];
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web {
    if (web==self.web) [self reopenPaper:nil];
    else if (web==self.home && !self.web) [web loadFileURL:self.index allowingReadAccessToURL:self.index.URLByDeletingLastPathComponent];
}
- (void)applicationDidBecomeActive:(NSNotification *)note {
    WKWebView *web=self.web;
    if (!web.URL || web.loading) return;
    [web evaluateJavaScript:@"!!document.getElementById('paper')" completionHandler:^(id ready,NSError *error){
        if (self.web==web && !web.loading && ![ready boolValue]) [self reopenPaper:nil];
    }];
}
- (void)menus {
    NSMenu *bar=[NSMenu new];
    NSArray *entries=@[
        @[@"Paper Logic", @[@"About Paper Logic",@"orderFrontStandardAboutPanel:",@""],
          @[@"Hide Paper Logic",@"hide:",@"h"], @[@"Quit Paper Logic",@"terminate:",@"q"]],
        @[@"File", @[@"Open…",@"chooseFile:",@"o"], @[@"Library",@"showLibrary:",@"l"],
          @[@"Reopen Reading",@"reopenPaper:",@"r"],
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
- (void)applicationDidFinishLaunching:(NSNotification *)note {
    [self menus];
    self.index=[NSBundle.mainBundle.resourceURL URLByAppendingPathComponent:@"macos/library.html"];
    NSSize area=NSScreen.mainScreen.visibleFrame.size;
    NSRect bounds=NSMakeRect(0,0,MIN(1450,area.width-58),MIN(960,area.height-88));
    self.window=[[NSWindow alloc] initWithContentRect:bounds styleMask:NSWindowStyleMaskTitled |
        NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable
        backing:NSBackingStoreBuffered defer:NO];
    self.window.title=@"Paper Logic";
    self.window.minSize=NSMakeSize(480,510);
    self.window.releasedWhenClosed=NO;
    self.window.tabbingMode=NSWindowTabbingModeDisallowed;
    [self.window center];
    [self.window setFrameAutosaveName:@"Paper Logic Library"];
    self.back=[NSTitlebarAccessoryViewController new];
    NSButton *button=[NSButton buttonWithTitle:@"Library" target:self action:@selector(showLibrary:)];
    button.bezelStyle=NSBezelStyleTexturedRounded;
    button.toolTip=@"Return to library (⌘L)";
    button.frame=NSMakeRect(0,0,78,24);
    self.back.view=button;
    self.back.layoutAttribute=NSLayoutAttributeLeft;
    WKWebViewConfiguration *config=[WKWebViewConfiguration new];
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
- (void)application:(NSApplication *)application openFiles:(NSArray<NSString *> *)files {
    if (!files.count || self.job) {
        NSBeep();
        [application replyToOpenOrPrint:NSApplicationDelegateReplyCancel];
        return;
    }
    self.pending=files.firstObject;
    [self showLibrary:nil];
    [self deliverFile];
    [application replyToOpenOrPrint:NSApplicationDelegateReplySuccess];
}
- (void)chooseFile:(id)sender {
    if (self.job) return;
    NSOpenPanel *panel=NSOpenPanel.openPanel;
    panel.allowedContentTypes=@[UTTypePDF,UTTypeZIP,UTTypeHTML,[UTType typeWithFilenameExtension:@"tex"],
                                [UTType typeWithFilenameExtension:@"paperlogic"]];
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse r){
        if (r!=NSModalResponseOK) return;
        self.pending=panel.URL.path;
        [self showLibrary:nil];
        [self deliverFile];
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
    if ([op isEqual:@"cancel"]) {
        self.cancelled=YES;
        if (self.job.running) [self.job terminate];
    } else if ([op isEqual:@"chooseFile"]) [self chooseFile:nil];
    else if ([op isEqual:@"inspect"] && [self.chosen.pathExtension.lowercaseString isEqual:@"pdf"])
        [NSWorkspace.sharedWorkspace openURL:[NSURL fileURLWithPath:self.chosen]];
    else if ([op isEqual:@"chooseFolder"]) [self folderPanel];
    else if ([op isEqual:@"showFolder"]) [self showPaper:nil];
    else if ([op isEqual:@"guide"]) {
        NSString *guide=[req[@"agent"] isEqual:@"claude"] ?
            @"https://code.claude.com/docs/en/setup" : @"https://developers.openai.com/codex/cli/";
        [NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:guide]];
    } else if ([@[@"library",@"read",@"useDefault",@"accounts",@"login",@"model"] containsObject:op]) {
        if (req[@"file"] && ![req[@"file"] isEqual:self.chosen]) return;
        [self run:req];
    }
}
- (void)accept:(NSDictionary *)answer {
    if ([answer[@"state"] isEqual:@"configured"]) self.folder=answer[@"folder"];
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
    self.readingID=answer[@"id"];
    self.reader=url;
    self.web=[[WKWebView alloc] initWithFrame:self.window.contentView.bounds configuration:[WKWebViewConfiguration new]];
    self.web.autoresizingMask=NSViewWidthSizable | NSViewHeightSizable;
    self.web.navigationDelegate=self;
    self.web.UIDelegate=self;
    self.window.title=answer[@"title"];
    [self.window addTitlebarAccessoryViewController:self.back];
    [self.window.contentView addSubview:self.web];
    self.home.hidden=YES;
    [self.window makeFirstResponder:self.web];
    [self.web loadRequest:[NSURLRequest requestWithURL:url]];
}
- (void)run:(NSDictionary *)request {
    NSString *op=request[@"op"];
    BOOL reading=[op isEqual:@"read"],login=[op isEqual:@"login"];
    if ((reading && self.job) || (login && self.login)) return;
    if (reading && !request[@"recover"]) self.focusUntil=request[@"analyze"] ? 0 : NSProcessInfo.processInfo.systemUptime+4;
    NSTask *task=[NSTask new];
    NSString *root=NSBundle.mainBundle.resourcePath;
    BOOL local=[NSBundle.mainBundle.infoDictionary[@"PaperLogicLocalBuild"] boolValue];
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
                    dispatch_async(dispatch_get_main_queue(),^{ [self send:event]; });
            }
        }
        [task waitUntilExit];
        dispatch_async(dispatch_get_main_queue(),^{
            if (reading) self.job=nil;
            if (login) self.login=nil;
            if (reading && self.cancelled) [self send:@{@"state":@"cancelled"}];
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
    if (web==self.web && action.navigationType==WKNavigationTypeLinkActivated &&
        [@[@"https",@"http"] containsObject:url.scheme]) [NSWorkspace.sharedWorkspace openURL:url];
    decide(WKNavigationActionPolicyCancel);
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
