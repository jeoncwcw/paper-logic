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

int main(int argc, const char **argv) {
    @autoreleasepool {
        if (argc<3) return 1;
        NSURL *url=[NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[2]]];
        PDFDocument *pdf=[[PDFDocument alloc] initWithURL:url];
        if (!pdf || pdf.isLocked || !pdf.pageCount) return 2;
        NSString *mode=[NSString stringWithUTF8String:argv[1]];
        if ([mode isEqual:@"image"] && argc==4) {
            NSInteger n=atoi(argv[3]);
            if (n<1 || n>pdf.pageCount) return 3;
            PDFPage *page=[pdf pageAtIndex:n-1];
            NSRect r=[page boundsForBox:kPDFDisplayBoxCropBox];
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
        if (count>1000) return 5;
        for (NSUInteger i=0;i<count;i++) @autoreleasepool {
            PDFPage *page=[pdf pageAtIndex:i];
            NSRect frame=[page boundsForBox:kPDFDisplayBoxCropBox];
            PDFSelection *selection=[page selectionForRange:NSMakeRange(0,page.numberOfCharacters)];
            NSMutableArray *lines=[NSMutableArray array];
            for (PDFSelection *row in selection.selectionsByLine)
            for (PDFSelection *line in columns(row,page,frame)) {
                NSRect r=[line boundsForPage:page];
                if (!line.string.length || NSIsEmptyRect(r)) continue;
                [lines addObject:@[@(NSMinX(r)-NSMinX(frame)),@(NSMaxY(frame)-NSMaxY(r)),
                                   @(NSWidth(r)),@(NSHeight(r)),line.string]];
            }
            [pages addObject:@{@"width":@(NSWidth(frame)),@"height":@(NSHeight(frame)),@"lines":lines}];
        }
        NSString *title=pdf.documentAttributes[PDFDocumentTitleAttribute] ?: @"";
        NSData *data=[NSJSONSerialization dataWithJSONObject:@{@"pages":pages,@"title":title} options:0 error:nil];
        if (!data) return 6;
        [NSFileHandle.fileHandleWithStandardOutput writeData:data];
    }
    return 0;
}
