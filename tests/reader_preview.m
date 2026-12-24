// Exercise real native WebKit and the Mac bridge in an isolated offscreen preview.
#define main PaperLogicMain
#import "Reader.m"
#undef main

static void Fail(NSInteger phase,NSString *reason) {
    fprintf(stderr,"FAIL step %ld %s\n",(long)phase,reason.UTF8String);
    exit(1);
}
@interface Trial : Reader
@property NSInteger stage,waits;
@property NSArray<NSArray<NSString *> *> *steps;
@property (strong) WKWebsiteDataStore *storage;
@property (weak) WKWebView *leaving;
@end
@implementation Trial
- (void)focusWindow {} // Never activate the app or show its window.
- (void)openReadingURL:(NSURL *)url {
    // Intercept only the last system call. Never open a real user tab.
    if (![url.scheme isEqual:@"http"] || ![url.host isEqual:@"127.0.0.1"] ||
        [url.port isEqual:self.reader.port] || url.query || ![url.fragment hasPrefix:@"saved/"] ||
        ![url.fragment containsString:@"/s44"] || [url.absoluteString containsString:self.report.path])
        Fail(self.stage,@"wrong browser handoff");
    if (getenv("PAPER_LOGIC_MAC_PAIRED")) {
        NSString *base=NSProcessInfo.processInfo.environment[@"PAPER_LOGIC_MAC_CHECK"];
        NSString *signal=[base stringByAppendingPathComponent:@".browser-test"];
        if (![url.absoluteString writeToFile:signal atomically:YES encoding:NSUTF8StringEncoding error:nil])
            Fail(self.stage,@"browser peer unavailable");
    }
    [self.web evaluateJavaScript:@"document.body.dataset.browser='ok'" completionHandler:nil];
}
- (WKWebViewConfiguration *)viewConfiguration {
    WKWebViewConfiguration *config=[super viewConfiguration];
    if (!self.storage) self.storage=WKWebsiteDataStore.nonPersistentDataStore;
    config.websiteDataStore=self.storage;
    return config;
}
- (void)confirm:(NSString *)title warning:(NSString *)warning then:(void (^)(BOOL))done {
    Fail(self.stage,warning);
}
- (void)accept:(NSDictionary *)answer {
    if ([answer[@"state"] isEqual:@"error"]) Fail(self.stage,answer[@"message"]);
    [super accept:answer];
}
- (void)run:(NSDictionary *)request {
    BOOL stable=getenv("PAPER_LOGIC_MAC_STABLE")!=NULL;
    if (stable) {
        NSDictionary *env=NSProcessInfo.processInfo.environment;
        NSString *papers=[env[@"PAPER_LOGIC_MAC_CHECK"] stringByAppendingPathComponent:@"Papers"];
        if (IsPreview() || ![papers isEqual:env[@"PAPER_LOGIC_HOME"]]) Fail(self.stage,@"unexpected library");
    }
    if ((!stable&&!IsPreview())||![@[@"library",@"read",@"findNotes",@"accounts",@"collection",@"browser",@"trash"] containsObject:request[@"op"]])
        Fail(self.stage,@"unexpected operation");
    [super run:request];
}
- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    // View, action, readiness condition, then one user action in the page.
    self.steps=@[
        @[@"home",
          @"Bundled home lists both saved papers",
          @"all('#papers .row').length===2&&sample()",
          @"if(!pick('#public').hidden&&pick('#public').checked)throw Error('public search');sample().click()"],
        @[@"read",
          @"One local reader opens in preview mode",
          @"pick('#paper')&&pick('.digest-step')",
          @"if(!location.search.includes('desktop=1')||pick('a[href^=\"codex:\"]'))throw Error('external link');pick('#lookup').click()"],
        @[@"read",
          @"Search resolves the AV2 result",
          @"pick('#inside input')",
          @"input(pick('#inside input'),'298.62');pick('.find-list .choice').click()"],
        @[@"read",
          @"Table search points to the right cell",
          @"pick('.cell-hit')?.innerText.includes('298.62')",
          @"hit('Note on value')"],
        @[@"read",
          @"Author note stays linked to Table S3",
          @"pick('.book-editor textarea')",
          @"input(pick('.book-editor textarea'),'Check AV2 and the rotation value.');pick('.book-save').click()"],
        @[@"read",
          @"Note saved on disk",
          @"pick('.book-sync')?.innerText==='Saved locally'&&pick('.note-text')?.innerText.includes('AV2')",
          @"pick('.note-row .notebook-source').click()"],
        @[@"read",
          @"Note reopens selected cell",
          @"pick('.cell-hit')?.innerText.includes('298.62')",
          @"hit('Ask about value')"],
        @[@"read",
          @"Ask retains scope and the correct result",
          @"pick('#sentence-s44.spotlight')&&pick('.focus-text')?.textContent.includes('298.62')",
          @"if(!pick('.compose .send').textContent.includes('Try reply'))throw Error('provider connected');input(pick('[name=question]'),'How do the corners change on AV2?');pick('.compose .send').click()"],
        @[@"read",
          @"Practice answer retained",
          @"pick('.exchange .agent-name')?.innerText==='Offline example'",
          @"if(pick('.exchange .citation-text').offsetHeight)throw Error('Sources started open');pick('.show-quotes').click()"],
        @[@"read",
          @"Sources separates the original passage and its interpretation",
          @"pick('.exchange .citation-text')?.offsetHeight>0&&pick('.source-meaning strong')?.innerText==='AI interpretation'",
          @"pick('.show-quotes').click();pick('.open-codex').click()"],
        @[@"read",
          @"Codex review stays local",
          @"pick('.transfer-preview textarea')?.value.includes('AV2')",
          @"if(pick('a[href^=\"codex:\"]'))throw Error('external link');pick('#dismiss').click();pick('#home').click()"],
        @[@"home",
          @"Return through native navigation bridge",
          @"sample()?.innerText.includes('1 note')",
          @"sample().closest('.entry').querySelector('.details').click()"],
        @[@"home",
          @"Saved note available in library details",
          @"pick('#show-note')&&!pick('#show-note').hidden",
          @"if(!pick('#source').innerText.includes('Open source'))throw Error('Expected a visual source');pick('#source').click()"],
        @[@"read",@"Latest source reopens the selected table measurement",
          @"pick('.cell-hit')?.textContent.includes('298.62')",
          @"pick('#dismiss').click();pick('#home').click()"],
        @[@"home",@"Reopen details from the same library",
          @"sample()?.innerText.includes('1 note')",
          @"sample().closest('.entry').querySelector('.details').click()"],
        @[@"home",@"View note keeps the written comment visible",
          @"pick('#show-note')&&!pick('#show-note').hidden",
          @"pick('#show-note').click()"],
        @[@"read",
          @"Reopen the exact saved note",
          @"pick('.note-text')?.textContent.includes('Check AV2')",
          @"pick('.note-row .note-excerpt').click()"],
        @[@"read",
          @"Round trip keeps the measured value",
          @"pick('.cell-hit')?.textContent.includes('365.33 → 298.62')",
          @"hit('Read result')"],
        @[@"read",
          @"Source link resolves paragraph 14 sentence 2",
          @"pick('#sentence-s44.picked')",
          @"pick('#storage').click()"],
        @[@"read",@"A Mac window alone does not count as a browser tab",
          @"pick('a[href^=\"paper-logic://browser/\"]')?.textContent==='Open in browser'",
          @"pick('a[href^=\"paper-logic://browser/\"]').click()"],
        @[@"read",@"Open in browser passes this exact sentence to the same local reader",
          @"document.body.dataset.browser==='ok'&&!pick('#drawer').open",
          @"pick('#discuss').click();input(pick('[name=question]'),'Why mention rotation?');pick('.compose .send').click()"],
        @[@"read",
          @"Start a follow-up in the current conversation",
          @"pick('.exchange .question-text')?.textContent.includes('Why mention rotation?')",
          @"input(pick('[name=question]'),'Does this apply to static pairs?')",
          @"reload"],
        @[@"read",
          @"Reopen Reading keeps the unfinished question",
          @"pick('#paper')&&pick('[name=question]')?.value==='Does this apply to static pairs?'",
          @"pick('#discuss').click()"],
        @[@"read",
          @"Prior reply and specific source are still available",
          @"pick('.exchange .question-text')?.textContent.includes('Why mention rotation?')&&pick('.exchange .answer')?.textContent.includes('From the saved review')",
          @"if (pick('.exchange .answer').dataset.discuss!=='s44')throw Error('Earlier question lost its sentence')",
          @"recover"],
        @[@"read",
          @"Web content recovery keeps the draft",
          @"pick('#paper')&&pick('[name=question]')?.value==='Does this apply to static pairs?'",
          @"pick('#discuss').click()"],
        @[@"read",
          @"Conversation survives a second WebKit view replacement",
          @"pick('.exchange .answer')?.dataset.discuss==='s44'",
          @"input(pick('[name=question]'),'');pick('#notes').click()"],
        @[@"read",
          @"Saved table comment survives reloading the reading",
          (getenv("PAPER_LOGIC_MAC_PAIRED")?
            @"all('.note-text').some(n=>n.textContent.includes('Check AV2'))&&all('.note-text').some(n=>n.textContent.includes('rises'))":
            @"pick('.note-text')?.textContent.includes('Check AV2')"),
          @"", @"repeat"],
        @[@"home",
          @"A repeated failure stops recovery at the library",
          @"!!sample()",
          @"if(all('#papers .row').length!==2)throw Error('Library changed')"]
    ];
    if (getenv("PAPER_LOGIC_MAC_PAIRED")) {
        NSMutableArray *steps=self.steps.mutableCopy;
        NSString *select=@"const n=[...pick('#sentence-s44').childNodes].find(n=>n.nodeType===3&&n.data.includes('corner error'));"
          "const i=n.data.indexOf('corner error'),r=new Range();r.setStart(n,i);r.setEnd(n,i+12);"
          "getSelection().removeAllRanges();getSelection().addRange(r)";
        NSArray *shared=@[
            @[@"read",@"Select corner error in the Mac reader",@"document.body.dataset.browser==='ok'&&!pick('#drawer').open",select],
            @[@"read",@"Share a yellow highlight",@"!pick('#selection-actions').hidden",
              (@"pick('#selection-actions [data-ink=gold]').click();window.savedDocument=document;"
               "input(pick('[name=question]'),'A private question.')")],
            @[@"peer",@"Receive lilac from Chrome",@"CSS.highlights.get('ink-lilac')?.size===1",
              @"if([...CSS.highlights.get('ink-lilac')][0].toString()!=='corner error')throw Error('Anchor changed');pick('#storage').click()"],
            @[@"read",@"Recognize the existing tab",@"pick('a[href^=\"paper-logic://browser/\"]')?.textContent==='Open another tab'",
              @"pick('#dismiss').click();pick('#highlighter').click()"],
            @[@"read",@"Select the same words with the highlighter",@"!pick('#ink-bar').hidden",select],
            @[@"read",@"Change the highlight in the Mac reader",@"getSelection().toString()==='corner error'&&pick('#selection-actions').hidden",
              @"pick('#ink-bar [data-ink=sky]').click()"],
            @[@"read",@"Undo just the last color change",@"CSS.highlights.get('ink-sky')?.size===1",
              @"pick('#ink-bar [aria-label=\"Undo last highlight\"]').click()"],
            @[@"read",@"Check that the previous color is back",@"CSS.highlights.get('ink-lilac')?.size===1",select],
            @[@"read",@"Share a green highlight",@"getSelection().toString()==='corner error'",
              @"pick('#ink-bar [data-ink=sage]').click();pick('#ink-bar button:last-child.text-button').click()"],
            @[@"peer",@"Receive deletion without reloading or losing a draft",
              @"!CSS.highlights.get('ink-sage')?.size&&!CSS.highlights.get('ink-lilac')?.size",
              @"if(window.savedDocument!==document||pick('[name=question]').value!=='A private question.')throw Error('Lost draft')"],
            @[@"peer",@"Find the second error tagged by the skill",
              @"CSS.highlights.get('ink-sky')?.size===1&&!CSS.highlights.get('ink-gold')?.size",
              (@"const r=[...CSS.highlights.get('ink-sky')][0],s=r.startContainer.data;"
               "if(r.toString()!=='error'||!s.slice(0,r.startOffset).endsWith('rotation '))throw Error('Wrong metric');"
               "const box=r.getBoundingClientRect();getSelection().removeAllRanges();"
               "r.startContainer.parentElement.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:box.x+2,clientY:box.y+2}))")],
            @[@"read",@"Choose Open in Browser with the rotation note open",
              @"pick('.annotation-entry .occurrence')?.textContent==='Match 2 of 2'",
              @"if(!pick('.annotation-entry p').textContent.includes('rises'))throw Error('Missing note')",@"browser"],
            @[@"read",@"Offer only the saved reference to the second error",
              @"pick('.browser-sheet .book-save')?.textContent==='Send to open tab'",
              (@"if(!pick('.browser-sheet a').href.match(/paragraph\\/p14\\/s44\\/note\\/[\\w-]+$/))throw Error('Wrong note position');"
               "pick('.browser-sheet .book-save').click()")],
            @[@"read",@"Dismiss the browser options",@"pick('.browser-sheet')?.textContent.includes('within two minutes')",
              @"pick('.browser-sheet .icon').click()"],
            @[@"peer",@"Receive the new color from Chrome",
              @"CSS.highlights.get('ink-gold')?.size===1",
              (@"const r=[...CSS.highlights.get('ink-gold')][0],box=r.getBoundingClientRect();"
               "r.startContainer.parentElement.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:box.x+2,clientY:box.y+2}))")],
            @[@"read",@"Keep the rotation note when changing color",
              @"pick('.annotation-entry .occurrence')?.textContent==='Match 2 of 2'",
              @"pick('.annotation-card [data-ink=lilac]').click();pick('#lookup').click()"],
            @[@"read",@"Find the tracking error in Table S9",@"pick('#inside input')",
              @"input(pick('#inside input'),'+0.386');pick('.find-list .choice').click()"],
            @[@"read",@"Open the File menu from a selected value",
              @"pick('.cell-hit')?.textContent.includes('+0.386')",@"",@"browser"],
            @[@"read",@"Offer the exact cell without sending its text",
              @"pick('.browser-sheet .book-save')?.textContent==='Send to open tab'",
              (@"if(!pick('.browser-sheet a').href.match(/paragraph\\/p17\\/s59\\/exhibit\\/\\d+-data-\\d+-\\d+$/))throw Error('Wrong table position');"
               "pick('.browser-sheet .book-save').click()")],
            @[@"read",@"Keep the table open after sending",@"pick('.browser-sheet')?.textContent.includes('within two minutes')",
              @"pick('.browser-sheet .icon').click()"],
            @[@"read",@"Check the same interval is still visible",
              @"!pick('.browser-sheet')&&pick('#drawer').open&&pick('.cell-hit')?.textContent.includes('+0.746')",
              @"pick('#dismiss').click()"],
            @[@"peer",@"Leave the note in place after Chrome clears its color",
              @"!CSS.highlights.get('ink-sky')?.size&&!CSS.highlights.get('ink-lilac')?.size",
              (@"if(pick('[name=question]').value!=='A private question.')throw Error('Lost draft after changing color');"
               "input(pick('[name=question]'),'');location.hash='motion/_frame-camera-38-result'")],
            @[@"read",@"Keep the parked car selected at frame 38",
              @"pick('.scrub')?.value==='38'&&pick('[data-anchor=result]')?.getAttribute('aria-pressed')==='true'",
              @"pick('#storage').click()"],
            @[@"read",@"Offer the same scene to the existing tab",
              @"pick('#inside')?.textContent.includes('Send to open tab')",
              @"hit('Send to open tab')"],
            @[@"read",@"Send one local reading position without launching another app",
              @"pick('#inside')?.textContent.includes('within two minutes')",
              @"pick('#dismiss').click();location.hash='paragraph/p14/s44'"],
            @[@"read",@"Return to the sentence independently of Chrome",@"pick('#sentence-s44.picked')",@"void 0"]
        ];
        NSUInteger at=[steps indexOfObjectPassingTest:^BOOL(NSArray *step,NSUInteger index,BOOL *stop){
            return [step[1] hasPrefix:@"Open in browser passes"];
        }];
        [steps insertObjects:shared atIndexes:[NSIndexSet indexSetWithIndexesInRange:NSMakeRange(at,shared.count)]];
        self.steps=steps;
    }
    if(getenv("PAPER_LOGIC_MAC_STABLE")){
        self.steps=@[
            @[@"home",@"Production starts on Find a paper",@"pick('#browse')?.offsetWidth",
              @"if(pick('#channel').offsetWidth)throw Error('Preview profile');pick('#settings').click()"],
            @[@"home",@"Settings include the analysis defaults",@"pick('#settings-done').offsetWidth",
              @"if(!pick('#checks').checked||pick('#fullAnalysis').checked)throw Error('defaults');pick('#settings-done').click();pick('#browse').click()"],
            @[@"home",@"Open a saved edition",@"sample()?.offsetWidth",@"sample().click()"],
            @[@"read",@"The brand links to Home",@"pick('#home')?.href==='paper-logic://home'",@"pick('#home').click()"],
            @[@"home",@"Home remains reachable from a paper",@"pick('#browse')?.offsetWidth",@"pick('#browse').click()"],
            @[@"home",@"Open the same edition from Library",@"sample()?.offsetWidth",@"sample().click()"],
            @[@"read",@"The back arrow links to Library",@"pick('#back-to-library')?.href==='paper-logic://library'",@"pick('#back-to-library').click()"],
            @[@"home",@"Return to the same list",@"sample()?.offsetWidth",@"sample().closest('.entry').querySelector('.details').click()"],
            @[@"home",@"Delete only this reading",@"pick('#delete-paper').offsetWidth",@"pick('#delete-paper').click()"],
            @[@"home",@"Confirm the exact title",@"pick('#trash-confirm')?.open&&pick('#trash-title').textContent.includes('MoCA4D')",
              @"pick('#trash-accept').click()"],
            @[@"home",@"The paper leaves the active library",@"!sample()&&pick('#paper-status button')",
              @"pick('[data-scope=trash]').click()"],
            @[@"home",@"Restore the saved paper",@"pick('.restore-paper')?.offsetWidth",@"pick('.restore-paper').click()"],
            @[@"home",@"Show the restored edition",@"!pick('.restore-paper')&&pick('#paper-status button')",@"pick('#paper-status button').click()"],
            @[@"home",@"Open it without reanalysis",@"sample()?.offsetWidth",@"sample().click()"],
            @[@"read",@"The map still opens",@"pick('#paper')&&pick('.digest-step')",@"pick('#home').click()"]
        ];
    }
    if(getenv("PAPER_LOGIC_MAC_PRINT")){
        self.steps=@[
            @[@"home",@"An imported PDF is available in the local library",
              @"all('#papers .row').some(n=>n.textContent.includes('Study Methods'))",
              @"all('#papers .row').find(n=>n.textContent.includes('Study Methods')).click()"],
            @[@"read",@"Open the original page by default",
              @"pick('#page.is-pdf .pdf-image[src]')?.naturalWidth>500&&pick('.digest-step')",
              @"pick('.digest-step[data-step=\"1\"]').click()"],
            @[@"read",@"The map points to the second page",
              @"pick('.pdf-word.picked[data-sid=s9]')&&pick('.pdf-number').value==='2'",
              @"pick('.pdf-word[data-sid=s10]').click()"],
            @[@"read",@"A printed sentence opens the matching paragraph",
              @"pick('.paragraph-sheet')&&pick('.pdf-word.picked[data-sid=s10]')",
              @"pick('.pdf-nav [aria-label=\"Zoom in\"]').click()"],
            @[@"read",@"Keep ink aligned after zoom",
              @"pick('.pdf-fit').textContent.includes('120')&&Math.abs(pick('.pdf-word.picked').getBoundingClientRect().top-pick('.pdf-band.picked').getBoundingClientRect().top)<1.5",
              @"const w=all('.pdf-word[data-sid=s10]');getSelection().setBaseAndExtent(w[1].firstChild,0,w[2].firstChild,8)"],
            @[@"read",@"An exact phrase can be marked on the original",
              @"!pick('#selection-actions').hidden",@"pick('#selection-actions [data-ink=teal]').click()"],
            @[@"read",@"Keep the same highlight when switching to Paper Logic",
              @"CSS.highlights.get('ink-teal')?.size===1",@"pick('.pdf-reflow').click()"],
            @[@"read",@"Check the original words and return to print",
              @"!pick('#page.is-pdf')&&pick('#sentence-s10.picked')&&CSS.highlights.get('ink-teal')?.size===1",
              @"if(![...CSS.highlights.get('ink-teal')].some(r=>r.toString()==='groups differed'))throw Error('wrong phrase');pick('.pdf-original').click()"],
            @[@"read",@"The printed page, highlight and paragraph return together",
              @"pick('.pdf-sheet:nth-child(2) .pdf-image[src]')?.naturalWidth>500&&pick('.pdf-word.picked[data-sid=s10]')&&CSS.highlights.get('ink-teal')?.size===1",
              @"if(![...CSS.highlights.get('ink-teal')].some(r=>r.toString()==='groups differed'))throw Error('wrong PDF phrase')"]
        ];
    }
    [super applicationDidFinishLaunching:notification];
    if (self.window.visible) Fail(0,@"unexpected window");
    [self.window setContentSize:NSMakeSize(1040,730)];
    [self next];
}
- (void)later {
    if (++self.waits>92) Fail(self.stage,@"timed out");
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,100*NSEC_PER_MSEC),dispatch_get_main_queue(),^{[self next];});
}
- (void)next {
    if (self.window.visible) Fail(self.stage,@"unexpected window");
    if (self.stage>=self.steps.count) {
        printf("PASS %ld native WebKit steps without displaying a window\n",(long)self.stage);exit(0);
    }
    NSArray *step=self.steps[self.stage];
    // Offscreen WebKit stays hidden. Exercise the app's actual foreground callback.
    if ([step[0] isEqual:@"peer"] && self.waits%12==11)
        [self applicationDidBecomeActive:[NSNotification notificationWithName:NSApplicationDidBecomeActiveNotification object:NSApp]];
    if (self.stage==10 && self.waits==1) [self.window setContentSize:NSMakeSize(590,630)];
    BOOL inHome=[step[0] isEqual:@"home"];
    WKWebView *w=inHome?self.home:self.web;
    if (!w || w==self.leaving || w.loading || !w.URL || (inHome&&self.web)){[self later];return;}
    if(self.waits==76&&getenv("PAPER_LOGIC_MAC_PRINT"))
        [w evaluateJavaScript:@"[JSON.parse(document.getElementById('bundle').textContent).live.original,document.visibilityState,document.fonts.status,document.querySelector('.pdf-toolbar')?.innerText,document.querySelector('.pdf-hint')?.innerText,document.querySelector('.pdf-image')?.naturalWidth,document.querySelector('#page')?.className,document.querySelector('#page .picked')?.id,document.querySelector('#notice')?.textContent]" completionHandler:^(id result,NSError *error){
            NSLog(@"Printed trial state %@ %@",result,error);
        }];
    NSString *source=[@"const pick=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],"
      "hit=s=>all('#inside button').find(b=>b.textContent.trim()===s).click(),"
      "input=(n,v)=>{n.value=v;n.dispatchEvent(new Event('input',{bubbles:true}))},"
      "sample=()=>all('#papers .row').find(n=>n.textContent.includes('Inside MoCA4D'));"
      "if(!(" stringByAppendingFormat:@"%@))return 'wait';%@;return 'ok';",step[2],step[3]];
    [w callAsyncJavaScript:source arguments:@{} inFrame:nil inContentWorld:WKContentWorld.pageWorld
        completionHandler:^(id result,NSError *error){
            if (error) Fail(self.stage,[error.userInfo[@"WKJavaScriptExceptionMessage"] description]?:error.localizedDescription);
            if ([result isEqual:@"ok"]) {
                printf("step %ld %s\n",(long)self.stage,[step[1] UTF8String]); fflush(stdout);
                if (step.count>4 && [step[4] isEqual:@"browser"]) [self browserOptions:self];
                else if (step.count>4) {
                    self.leaving=w;
                    if ([step[4] isEqual:@"reload"]) [self reopenPaper:self];
                    else {
                        // Exercise the actual delegate callback without terminating a shared process.
                        if ([step[4] isEqual:@"recover"]) self.lastRecovery=NSProcessInfo.processInfo.systemUptime-16;
                        [self webViewWebContentProcessDidTerminate:w];
                    }
                }
                self.stage++;self.waits=0;
            }
            [self later];
        }];
}
@end
int main(void) {
    @autoreleasepool {
        NSString *bundle=NSBundle.mainBundle.bundlePath;
        NSString *root=NSProcessInfo.processInfo.environment[@"PAPER_LOGIC_MAC_CHECK"];
        BOOL stable=getenv("PAPER_LOGIC_MAC_STABLE")!=NULL;
        NSString *folder=stable ? [root stringByAppendingPathComponent:@"Home/Applications"] : root;
        if (stable==IsPreview() || !root.length || ![bundle.stringByDeletingLastPathComponent isEqual:folder]
            || ![NSBundle.mainBundle.bundleIdentifier hasSuffix:@".uicheck"] ||
            ![NSFileManager.defaultManager fileExistsAtPath:[root stringByAppendingPathComponent:@".paper-logic-trial"]])
            Fail(0,@"expected a disposable test build");
        NSApplication *app=NSApplication.sharedApplication;
        [app setActivationPolicy:NSApplicationActivationPolicyProhibited];
        Trial *probe=[Trial new];app.delegate=probe;
        [app run];
    }
    return 1;
}
