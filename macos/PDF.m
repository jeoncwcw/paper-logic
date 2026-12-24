// Text positions and page images from the system PDF reader. Never execute document actions.
#import <PDFKit/PDFKit.h>
#import <Cocoa/Cocoa.h>

// PDFKit sometimes joins the ends of two columns into one selection. Split
// only on an actual, wide space crossing the gutter, never on a character.
static NSArray<PDFSelection *> *columns(PDFSelection *line, PDFPage *page, NSRect frame) {
    NSRect r=[line boundsForPage:page];
    CGFloat mid=NSMidX(frame);
    if (NSMinX(r)<mid-15 && NSMaxX(r)>mid+15 && [line numberOfTextRangesOnPage:page]==1) {
        NSRange range=[line rangeAtIndex:0 onPage:page];
        NSUInteger lo=range.location, hi=NSMaxRange(range);
        while (lo<hi) {
            NSUInteger i=lo+(hi-lo)/2;
            PDFSelection *one=[page selectionForRange:NSMakeRange(i,1)];
            NSRect glyph=[one boundsForPage:page];
            if (NSMaxX(glyph)<mid) { lo=i+1; continue; }
            if (NSMinX(glyph)>mid) { hi=i; continue; }
            if (i>range.location && i+1<NSMaxRange(range) && NSWidth(glyph)>MAX(12,1.3*NSHeight(r)) &&
                NSMaxX(glyph)<mid+.09*NSWidth(frame) && one.string.length &&
                ![one.string stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet].length) {
                PDFSelection *left=[page selectionForRange:NSMakeRange(range.location,i-range.location)];
                PDFSelection *right=[page selectionForRange:NSMakeRange(i+1,NSMaxRange(range)-i-1)];
                if (left && right) return @[left,right];
            }
            break;
        }
    }
    return @[line];
}

// PDFKit returns line locations in points from the upper left. Use that same
// coordinate space for a low-resolution ink mask and for the printed figure.
static BOOL raster(PDFPage *page, NSRect frame, BOOL mask, const char **args) {
    int pw=ceil(NSWidth(frame)),ph=ceil(NSHeight(frame));
    if (page.rotation || pw<1 || ph<1 || pw>1400 || ph>1400) return NO;
    int x=mask?0:atoi(args[0]),y=mask?0:atoi(args[1]);
    int w=mask?pw:atoi(args[2]),h=mask?ph:atoi(args[3]);
    if (x<0 || y<0 || x>=pw || y>=ph || w<1 || h<1 || w>pw-x || h>ph-y) return NO;
    double scale=mask?1:MIN(3.0,1800.0/MAX(w,h));
    int width=ceil(w*scale),height=ceil(h*scale);
    CGColorSpaceRef colors=mask?CGColorSpaceCreateDeviceGray():CGColorSpaceCreateDeviceRGB();
    CGContextRef c=CGBitmapContextCreate(NULL,width,height,8,mask?width:width*4,colors,
                                        (CGBitmapInfo)(mask?kCGImageAlphaNone:kCGImageAlphaNoneSkipLast));
    CGColorSpaceRelease(colors);
    if (!c) return NO;
    CGContextSetGrayFillColor(c,1,1);
    CGContextFillRect(c,CGRectMake(0,0,width,height));
    CGContextScaleCTM(c,scale,scale);
    CGContextTranslateCTM(c,-x,h+y-NSHeight(frame));
    [page drawWithBox:kPDFDisplayBoxCropBox toContext:c];
    NSData *data=nil;
    if (mask) {
        data=[NSData dataWithBytes:CGBitmapContextGetData(c) length:width*height];
    } else {
        CGImageRef image=CGBitmapContextCreateImage(c);
        if (image) {
            NSBitmapImageRep *rep=[[NSBitmapImageRep alloc] initWithCGImage:image];
            data=[rep representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
            CGImageRelease(image);
        }
    }
    CGContextRelease(c);
    if (!data.length) return NO;
    [NSFileHandle.fileHandleWithStandardOutput writeData:data];
    return YES;
}

// The printed page and the selectable text layer use the very same crop
// transform. No PDF actions, links or scripts are run by the reader.
static CGRect printedBounds(PDFPage *page) {
    CGRect box=[page boundsForBox:kPDFDisplayBoxCropBox];
    if (page.rotation%180) box.size=CGSizeMake(box.size.height,box.size.width);
    box.origin=CGPointZero;
    return box;
}

static BOOL printPage(PDFPage *page, NSInteger pixels, const char **clip) {
    CGRect frame=printedBounds(page);
    if (!page.pageRef || pixels<256 || pixels>(clip?16384:4096) || CGRectIsEmpty(frame)) return NO;
    CGFloat scale=pixels/frame.size.width;
    if (!clip) scale=MIN(scale,4096/frame.size.height);
    if (!isfinite(scale)||!isfinite(frame.size.height*scale)||frame.size.height*scale>99999) return NO;
    NSInteger fullW=MAX(1,round(frame.size.width*scale)), fullH=MAX(1,round(frame.size.height*scale));
    NSInteger x=clip?atoi(clip[0]):0, y=clip?atoi(clip[1]):0;
    NSInteger w=clip?atoi(clip[2]):fullW, h=clip?atoi(clip[3]):fullH;
    if (x<0 || y<0 || w<1 || h<1 || w>4096 || h>4096 || x+w>fullW || y+h>fullH) return NO;
    CGColorSpaceRef rgb=CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGContextRef ctx=CGBitmapContextCreate(NULL,w,h,8,w*4,rgb,(CGBitmapInfo)kCGImageAlphaNoneSkipLast);
    CGColorSpaceRelease(rgb);
    if (!ctx) return NO;
    CGRect out=CGRectMake(0,0,w,h);
    CGContextSetGrayFillColor(ctx,1,1);CGContextFillRect(ctx,out);
    // Clip in display pixels, keeping the page's original text and vector paths.
    CGContextTranslateCTM(ctx,-x,h+y-fullH);
    CGContextScaleCTM(ctx,fullW/frame.size.width,fullH/frame.size.height);
    CGContextSetInterpolationQuality(ctx,kCGInterpolationHigh);
    CGContextSetShouldAntialias(ctx,true);
    CGContextSetShouldSubpixelPositionFonts(ctx,true);
    CGContextConcatCTM(ctx,CGPDFPageGetDrawingTransform(page.pageRef,kCGPDFCropBox,frame,0,false));
    CGContextDrawPDFPage(ctx,page.pageRef);
    CGImageRef image=CGBitmapContextCreateImage(ctx);
    CGContextRelease(ctx);
    if (!image) return NO;
    NSBitmapImageRep *rep=[[NSBitmapImageRep alloc] initWithCGImage:image];
    CGImageRelease(image);
    NSData *data=[rep representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
    if (!data.length) return NO;
    [NSFileHandle.fileHandleWithStandardOutput writeData:data];
    return YES;
}

static NSArray *printedWords(PDFPage *page, PDFSelection *line, NSString *source, CGAffineTransform map, CGFloat height) {
    NSMutableArray *words=[NSMutableArray array];
    for (NSUInteger j=0;j<[line numberOfTextRangesOnPage:page];j++) {
        NSRange range=[line rangeAtIndex:j onPage:page];
        if (range.location==NSNotFound || NSMaxRange(range)>source.length) continue;
        NSString *text=[source substringWithRange:range];
        NSScanner *scan=[NSScanner scannerWithString:text];
        scan.charactersToBeSkipped=nil;
        NSCharacterSet *space=NSCharacterSet.whitespaceAndNewlineCharacterSet;
        while (!scan.isAtEnd) {
            [scan scanCharactersFromSet:space intoString:nil];
            NSUInteger start=scan.scanLocation;
            NSString *word=nil;
            if (![scan scanUpToCharactersFromSet:space intoString:&word]) break;
            NSRange part=NSMakeRange(range.location+start,scan.scanLocation-start);
            NSRect r=CGRectApplyAffineTransform([[page selectionForRange:part] boundsForPage:page],map);
            if (NSIsEmptyRect(r)) continue;
            [words addObject:@[@(round(NSMinX(r)*10)/10),@(round((height-NSMaxY(r))*10)/10),
                               @(round(NSWidth(r)*10)/10),@(round(NSHeight(r)*10)/10),word]];
        }
    }
    return words;
}

int main(int argc, const char **argv) {
    @autoreleasepool {
        if (argc<3) return 1;
        NSURL *url=[NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[2]]];
        PDFDocument *pdf=[[PDFDocument alloc] initWithURL:url];
        if (!pdf || pdf.isLocked || !pdf.pageCount) return 2;
        NSString *mode=[NSString stringWithUTF8String:argv[1]];
        if ([mode isEqual:@"render"] && (argc==5 || argc==9)) {
            NSInteger n=atoi(argv[3]);
            if (n<1 || n>pdf.pageCount) return 3;
            return printPage([pdf pageAtIndex:n-1],atoi(argv[4]),argc==9?argv+5:NULL)?0:4;
        }
        BOOL layout=[mode isEqual:@"layout"];
        if (([mode isEqual:@"image"] && (argc==4 || argc==8)) || ([mode isEqual:@"ink"] && argc==4)) {
            NSInteger n=atoi(argv[3]);
            if (n<1 || n>pdf.pageCount) return 3;
            PDFPage *page=[pdf pageAtIndex:n-1];
            NSRect r=[page boundsForBox:kPDFDisplayBoxCropBox];
            if (argc==8 || [mode isEqual:@"ink"])
                return raster(page,r,argc==4,argv+4)?0:4;
            double zoom=MIN(2.0,1660.0/MAX(r.size.width,r.size.height));
            NSSize size=NSMakeSize(r.size.width*zoom,r.size.height*zoom);
            NSImage *image=[page thumbnailOfSize:size forBox:kPDFDisplayBoxCropBox];
            NSBitmapImageRep *rep=[NSBitmapImageRep imageRepWithData:image.TIFFRepresentation];
            NSData *png=[rep representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
            if (!png) return 4;
            [NSFileHandle.fileHandleWithStandardOutput writeData:png];
            return 0;
        }
        NSMutableArray *pages=[NSMutableArray array];
        NSUInteger count=[mode isEqual:@"front"] ? 1 : pdf.pageCount;
        NSUInteger glyphs=0;
        if (count>1000) return 5;
        for (NSUInteger i=0;i<count;i++) @autoreleasepool {
            PDFPage *page=[pdf pageAtIndex:i];
            NSRect frame=layout?printedBounds(page):[page boundsForBox:kPDFDisplayBoxCropBox];
            CGAffineTransform map=CGAffineTransformIdentity;
            if (layout) {
                glyphs+=page.numberOfCharacters;
                if (glyphs>2000000 || !page.pageRef || CGRectIsEmpty(frame)) return 5;
                map=CGPDFPageGetDrawingTransform(page.pageRef,kCGPDFCropBox,frame,0,false);
            }
            PDFSelection *selection=[page selectionForRange:NSMakeRange(0,page.numberOfCharacters)];
            NSMutableArray *lines=[NSMutableArray array];
            NSString *source=layout?page.string:nil;
            for (PDFSelection *row in selection.selectionsByLine)
            for (PDFSelection *line in columns(row,page,layout?[page boundsForBox:kPDFDisplayBoxCropBox]:frame)) {
                NSRect r=[line boundsForPage:page];
                if (!line.string.length || NSIsEmptyRect(r)) continue;
                if (layout) {
                    NSArray *words=printedWords(page,line,source,map,NSHeight(frame));
                    if (words.count) [lines addObject:words];
                    continue;
                }
                [lines addObject:@[@(NSMinX(r)-NSMinX(frame)),@(NSMaxY(frame)-NSMaxY(r)),
                                   @(NSWidth(r)),@(NSHeight(r)),line.string]];
            }
            [pages addObject:@{@"width":@(NSWidth(frame)),@"height":@(NSHeight(frame)),@"lines":lines,
                               @"canCrop":@(page.rotation==0 && NSWidth(frame)<=1400 && NSHeight(frame)<=1400)}];
        }
        NSString *title=pdf.documentAttributes[PDFDocumentTitleAttribute] ?: @"";
        NSData *data=[NSJSONSerialization dataWithJSONObject:@{@"pages":pages,@"title":title} options:0 error:nil];
        if (!data) return 6;
        [NSFileHandle.fileHandleWithStandardOutput writeData:data];
    }
    return 0;
}
