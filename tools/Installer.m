// Finder draws the icons, filenames and drag targets. Supply only the stationery.
#import <AppKit/AppKit.h>

static void centered(NSString *text, NSFont *font, NSColor *ink, CGFloat top) {
    NSDictionary *style = @{NSFontAttributeName: font, NSForegroundColorAttributeName: ink};
    NSSize size = [text sizeWithAttributes:style];
    [text drawAtPoint:NSMakePoint((600-size.width)/2, 354-top-size.height) withAttributes:style];
}

int main(int argc, char **argv) {
    @autoreleasepool {
        if (argc != 2) return 1;
        for (int scale = 1; scale <= 2; ++scale) {
            NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL
                pixelsWide:600*scale pixelsHigh:354*scale bitsPerSample:8 samplesPerPixel:4
                hasAlpha:YES isPlanar:NO colorSpaceName:NSCalibratedRGBColorSpace
                bytesPerRow:0 bitsPerPixel:0];
            NSGraphicsContext.currentContext = [NSGraphicsContext graphicsContextWithBitmapImageRep:bitmap];
            NSAffineTransform *transform = NSAffineTransform.transform;
            [transform scaleBy:scale];
            [transform concat];
            [[NSColor colorWithSRGBRed:.969 green:.965 blue:.941 alpha:1] setFill];
            NSRectFill(NSMakeRect(0,0,600,354));
            centered(@"Logify the Paper", [NSFont fontWithName:@"IowanOldStyle-Roman" size:35] ?:
                [NSFont systemFontOfSize:34], [NSColor colorWithSRGBRed:.10 green:.15 blue:.13 alpha:1], 32);
            centered(@"Drag Paper Logic to Applications to install.", [NSFont systemFontOfSize:15],
                [NSColor colorWithSRGBRed:.31 green:.36 blue:.34 alpha:1], 88);
            centered(@"⟶", [NSFont systemFontOfSize:45 weight:NSFontWeightLight],
                [NSColor colorWithSRGBRed:.62 green:.21 blue:.13 alpha:1], 168);
            NSString *name = scale == 1 ? @"install.png" : @"install@2x.png";
            NSData *data = [bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
            if (![data writeToFile:[@(argv[1]) stringByAppendingPathComponent:name] atomically:YES]) return 2;
        }
    }
    return 0;
}
