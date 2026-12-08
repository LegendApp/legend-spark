#pragma once
namespace facebook::react {
enum class LayoutDirection { Undefined, LeftToRight, RightToLeft };
struct EdgeInsets { double left = 0, top = 0, right = 0, bottom = 0; };
struct LayoutMetrics { LayoutDirection layoutDirection = LayoutDirection::Undefined; EdgeInsets contentInsets{}; };
}
