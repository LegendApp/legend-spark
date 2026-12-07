#pragma once
#import <React/RCTBridgeModule.h>
namespace spark::binary {
template <class Spec> class Module final : public Spec { public: using Spec::Spec; };
}
