#pragma once
#include <memory>
#include <string>
#include <utility>
#include <vector>
namespace facebook::react {
struct EventEmitter { using Shared = std::shared_ptr<const EventEmitter>; virtual ~EventEmitter() = default; };
// Records what the controls send so tests/ui-controls.native.mm can read it back.
struct TextChange { std::string text; int eventCount; };
inline std::vector<TextChange> changes;
inline int inputFocuses = 0, inputBlurs = 0, inputSubmits = 0;
struct SparkTextInputEventEmitter : EventEmitter {
  struct Empty {};
  void onTextChange(TextChange event) const { changes.push_back(event); }
  void onInputFocus(Empty) const { ++inputFocuses; }
  void onInputBlur(Empty) const { ++inputBlurs; }
  void onSparkTextInputSubmit(Empty) const { ++inputSubmits; }
};
struct NativeSelectEventEmitter : EventEmitter {
  struct OnValueChange { std::string value; };
  void onValueChange(OnValueChange event) const {}
};
inline std::vector<std::pair<double, double>> segmentedSizes;
struct NativeSegmentedControlEventEmitter : EventEmitter {
  struct OnValueChange { std::string value; };
  void onValueChange(OnValueChange event) const {}
  struct OnIntrinsicSize { double width, height; };
  void onIntrinsicSize(OnIntrinsicSize event) const { segmentedSizes.push_back({event.width, event.height}); }
};
struct TextInputSearchEventEmitter : EventEmitter {
  using OnChangeText = TextChange;
  void onChangeText(OnChangeText event) const { changes.push_back(event); }
};
inline int missingSymbols = 0;
struct SFSymbolEventEmitter : EventEmitter {
  struct OnSymbolError { std::string name, message; };
  void onSymbolError(OnSymbolError event) const { ++missingSymbols; }
};
inline int buttonPresses = 0; inline std::vector<std::pair<double, double>> intrinsicSizes; inline std::vector<std::string> missingButtonSymbols;
struct SparkButtonEventEmitter : EventEmitter {
  struct OnButtonPress {}; struct OnIntrinsicSize { double height, width; }; struct OnSymbolError { std::string name, message; };
  void onSymbolError(OnSymbolError event) const { missingButtonSymbols.push_back(event.name); }
  void onButtonPress(OnButtonPress) const { ++buttonPresses; }
  void onIntrinsicSize(OnIntrinsicSize event) const { intrinsicSizes.push_back({event.width, event.height}); }
};
inline std::vector<std::pair<double, double>> progressSizes;
struct SparkProgressIndicatorEventEmitter : EventEmitter {
  struct OnIntrinsicSize { double height, width; };
  void onIntrinsicSize(OnIntrinsicSize event) const { progressSizes.push_back({event.width, event.height}); }
};
inline std::vector<std::string> radioChanges; inline std::vector<std::pair<double, double>> radioSizes;
struct SparkRadioGroupEventEmitter : EventEmitter {
  struct OnValueChange { std::string value; }; struct OnIntrinsicSize { double height, width; };
  void onValueChange(OnValueChange event) const { radioChanges.push_back(event.value); }
  void onIntrinsicSize(OnIntrinsicSize event) const { radioSizes.push_back({event.width, event.height}); }
};
}
