#pragma once
namespace facebook::react {
struct SparkTextInputComponentDescriptor {};
struct TextInputSearchComponentDescriptor {};
struct SFSymbolComponentDescriptor {};
struct NativeSelectComponentDescriptor {};
struct NativeSegmentedControlComponentDescriptor {};
struct SparkButtonComponentDescriptor {};
struct SparkProgressIndicatorComponentDescriptor {};
struct SparkRadioGroupComponentDescriptor {};
using ComponentDescriptorProvider = int;
template <class T> int concreteComponentDescriptorProvider() { return 0; }
}
