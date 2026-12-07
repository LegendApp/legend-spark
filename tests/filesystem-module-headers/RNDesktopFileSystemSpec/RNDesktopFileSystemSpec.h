#pragma once
#import <Foundation/Foundation.h>
#include <memory>
@protocol NativeDesktopFileSystemSpec <NSObject>
@end
namespace facebook::react {
class TurboModule { public: virtual ~TurboModule() = default; };
class ObjCTurboModule : public TurboModule { public: struct InitParams {}; explicit ObjCTurboModule(const InitParams &) {} };
class NativeDesktopFileSystemSpecJSI : public ObjCTurboModule { public: using ObjCTurboModule::ObjCTurboModule; };
}
