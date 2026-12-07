#pragma once
#import <Foundation/Foundation.h>
#include <memory>
@protocol NativeDesktopShortcutsSpec <NSObject>
@end
@protocol NativeKeyboardManagerSpec <NSObject>
@end
namespace facebook::react {
class TurboModule { public: virtual ~TurboModule() = default; };
class ObjCTurboModule : public TurboModule { public: struct InitParams {}; explicit ObjCTurboModule(const InitParams &) {} };
class NativeDesktopShortcutsSpecJSI : public ObjCTurboModule { public: using ObjCTurboModule::ObjCTurboModule; };
class NativeKeyboardManagerSpecJSI : public ObjCTurboModule { public: using ObjCTurboModule::ObjCTurboModule; };
}
