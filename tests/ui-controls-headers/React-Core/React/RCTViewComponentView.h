#pragma once
// A stand-in for React Native macOS's Fabric base view. tests/ui-controls.native.mm implements it.
#import <AppKit/AppKit.h>
#import <react/renderer/components/RNSparkUISpec/EventEmitters.h>
#import <react/renderer/components/RNSparkUISpec/Props.h>
#import <react/renderer/core/LayoutMetrics.h>
@interface RCTViewComponentView : NSView {
@public
  facebook::react::Props::Shared _props;
  facebook::react::EventEmitter::Shared _eventEmitter;
}
- (void)updateProps:(facebook::react::Props::Shared const &)props oldProps:(facebook::react::Props::Shared const &)oldProps;
- (void)updateLayoutMetrics:(const facebook::react::LayoutMetrics &)metrics oldLayoutMetrics:(const facebook::react::LayoutMetrics &)old;
- (void)updateEventEmitter:(facebook::react::EventEmitter::Shared const &)emitter;
- (void)layoutSubviews;
- (void)prepareForRecycle;
@end
