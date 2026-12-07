#pragma once
#import <react/renderer/components/RNSparkUISpec/Props.h>
inline NSColor *RCTUIColorFromSharedColor(const facebook::react::SharedColor &value) { return value.color; }
