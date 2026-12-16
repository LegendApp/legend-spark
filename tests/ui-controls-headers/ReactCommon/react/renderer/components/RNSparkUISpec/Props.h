#pragma once
#import <AppKit/AppKit.h>
#include <memory>
#include <string>
namespace facebook::react {
struct Props { using Shared = std::shared_ptr<const Props>; virtual ~Props() = default; };
// Mirrors react-native-macos: SharedColor wraps an NSColor, and the *FromColor helpers call -getRed:..., which throws for catalog and dynamic colors.
struct SharedColor { NSColor *color; explicit operator bool() const { return color != nil; } };
inline int channel(SharedColor value, int index) { CGFloat c[4]; [value.color getRed:&c[0] green:&c[1] blue:&c[2] alpha:&c[3]]; return (int)(c[index] * 255); }
inline int redFromColor(SharedColor value) { return channel(value, 0); } inline int greenFromColor(SharedColor value) { return channel(value, 1); }
inline int blueFromColor(SharedColor value) { return channel(value, 2); } inline int alphaFromColor(SharedColor value) { return channel(value, 3); }
enum class SparkTextInputVariant { Default, Borderless, Search };
struct SparkTextInputProps : Props {
  std::string defaultText, text, testId, accessibilityLabel, placeholder;
  bool controlled = false, disabled = false, multiline = false, handlesSubmit = false, autoFocus = false;
  bool showFocusRing = true;
  int eventCount = 0, maxLength = -1;
  SparkTextInputVariant variant = SparkTextInputVariant::Default;
  SharedColor color{};
  double fontSize = 0;
};
struct TextInputSearchProps : SparkTextInputProps { std::string appearance; };
struct SFSymbolProps : Props { std::string name, scale, accessibilityLabel; double size = 24, yOffset = 0; SharedColor color{}; };
struct NativeSelectProps : Props { std::string itemsJson, value, accessibilityLabel, accessibilityHint, testId; bool enabled = true, borderless = false; };
enum class NativeSegmentedControlControlSize { Regular, Small };
enum class NativeSegmentedControlDistribution { Fit, Fill };
struct NativeSegmentedControlProps : Props {
  std::string segmentsJson, value, accessibilityLabel, accessibilityHint, testId; bool enabled = true;
  NativeSegmentedControlControlSize controlSize = NativeSegmentedControlControlSize::Regular;
  NativeSegmentedControlDistribution distribution = NativeSegmentedControlDistribution::Fit;
};
enum class SparkButtonVariant { Default, Bordered, Borderless, Checkbox, Disclosure };
enum class SparkButtonControlSize { Regular, Small, Mini };
struct SparkButtonProps : Props { std::string title, accessibilityLabel, testId, symbol; bool disabled = false, checked = false; int checkedRevision = 0; SparkButtonVariant variant = SparkButtonVariant::Default; SparkButtonControlSize controlSize = SparkButtonControlSize::Regular; };
enum class SparkProgressIndicatorVariant { Bar, Spinner };
enum class SparkProgressIndicatorControlSize { Regular, Small, Mini };
struct SparkProgressIndicatorProps : Props { std::string accessibilityLabel; SparkProgressIndicatorVariant variant = SparkProgressIndicatorVariant::Bar; SparkProgressIndicatorControlSize controlSize = SparkProgressIndicatorControlSize::Regular; double value = 0; bool indeterminate = true; };
enum class SparkRadioGroupOrientation { Vertical, Horizontal };
enum class SparkRadioGroupControlSize { Regular, Small, Mini };
struct SparkRadioGroupProps : Props { std::string itemsJson, value, accessibilityLabel, testId; int selectionRevision = 0; bool enabled = true; SparkRadioGroupOrientation orientation = SparkRadioGroupOrientation::Vertical; SparkRadioGroupControlSize controlSize = SparkRadioGroupControlSize::Regular; };
}
