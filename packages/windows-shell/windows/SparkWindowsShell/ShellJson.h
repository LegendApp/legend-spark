#pragma once
#include <optional>
#include <string>
#include <vector>

#include <winrt/Windows.Data.Json.h>
#include <winrt/Windows.Foundation.Collections.h>

namespace spark::json {
using winrt::Windows::Data::Json::JsonArray;
using winrt::Windows::Data::Json::JsonObject;
using winrt::Windows::Data::Json::JsonValue;
using winrt::Windows::Data::Json::JsonValueType;

/** Text that is not an object reads as an empty one. */
inline JsonObject Object(std::string const &text) {
  JsonObject object{nullptr};
  return JsonObject::TryParse(winrt::to_hstring(text), object) ? object : JsonObject{};
}
inline JsonArray Array(std::string const &text) {
  JsonArray array{nullptr};
  return JsonArray::TryParse(winrt::to_hstring(text), array) ? array : JsonArray{};
}
inline bool Is(JsonObject const &object, std::wstring_view name, JsonValueType type) {
  return object.HasKey(name) && object.GetNamedValue(name).ValueType() == type;
}
inline std::optional<std::string> Text(JsonObject const &object, std::wstring_view name) {
  return Is(object, name, JsonValueType::String) ? std::optional(winrt::to_string(object.GetNamedString(name))) : std::nullopt;
}
inline std::optional<double> Number(JsonObject const &object, std::wstring_view name) {
  return Is(object, name, JsonValueType::Number) ? std::optional(object.GetNamedNumber(name)) : std::nullopt;
}
inline bool Flag(JsonObject const &object, std::wstring_view name, bool otherwise = false) {
  return Is(object, name, JsonValueType::Boolean) ? object.GetNamedBoolean(name) : otherwise;
}
inline std::vector<std::string> Texts(JsonArray const &array) {
  std::vector<std::string> result;
  for (auto const &value : array) if (value.ValueType() == JsonValueType::String) result.push_back(winrt::to_string(value.GetString()));
  return result;
}
inline std::optional<std::vector<std::string>> Texts(JsonObject const &object, std::wstring_view name) {
  return Is(object, name, JsonValueType::Array) ? std::optional(Texts(object.GetNamedArray(name))) : std::nullopt;
}

inline void Set(JsonObject const &object, std::wstring_view name, std::string_view value) { object.Insert(name, JsonValue::CreateStringValue(winrt::to_hstring(value))); }
inline void Set(JsonObject const &object, std::wstring_view name, double value) { object.Insert(name, JsonValue::CreateNumberValue(value)); }
inline void SetFlag(JsonObject const &object, std::wstring_view name, bool value) { object.Insert(name, JsonValue::CreateBooleanValue(value)); }
inline std::string Print(winrt::Windows::Data::Json::IJsonValue const &value) { return winrt::to_string(value.Stringify()); }
}  // namespace spark::json
