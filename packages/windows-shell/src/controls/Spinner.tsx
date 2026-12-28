import { useEffect, useState } from "react";
import { ActivityIndicator, Animated, Easing, type StyleProp, View, type ViewStyle } from "react-native";

import { optionalSvg } from "../svg";
import { useWindowsTheme } from "../theme";

/** WinUI's ProgressRing. `value` is 0 to 1; without one it turns. */
export function Spinner({ accessibilityLabel, size = 32, style, testID, value }: { accessibilityLabel?: string; size?: number; style?: StyleProp<ViewStyle>; testID?: string; value?: number | null }) {
  const { animations, colors } = useWindowsTheme();
  const indeterminate = value === undefined || value === null;
  const [rotation] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!indeterminate || !animations) return;
    rotation.setValue(0);
    const animation = Animated.loop(Animated.timing(rotation, { duration: 1100, easing: Easing.linear, toValue: 1, useNativeDriver: true }));
    animation.start();
    return () => animation.stop();
  }, [animations, indeterminate, rotation]);
  const svg = optionalSvg();
  const stroke = Math.max(2, size / 9);
  const circumference = Math.PI * (32 - (stroke * 32) / size);
  const length = circumference * (indeterminate ? 0.3 : Math.min(1, Math.max(0, value)));
  return (
    <View accessibilityLabel={accessibilityLabel ?? "Loading"} accessibilityRole="progressbar" accessibilityState={{ busy: indeterminate }} accessibilityValue={indeterminate ? undefined : { max: 100, min: 0, now: Math.round(value * 100) }} accessible style={[{ height: size, width: size }, style]} testID={testID}>
      {!svg ? <ActivityIndicator accessible={false} color={colors.accent} size={size} /> : (
      /* React Native Windows turns a view around its top left corner. Without a size, that is the center. */
      <Animated.View style={{ height: 0, left: size / 2, position: "absolute", top: size / 2, transform: [{ rotate: rotation.interpolate({ inputRange: [0, 1], outputRange: ["-90deg", "270deg"] }) }], width: 0 }}>
        <svg.Svg height={size} style={{ left: -size / 2, position: "absolute", top: -size / 2 }} viewBox="0 0 32 32" width={size}>
          <svg.Circle cx={16} cy={16} fill="none" r={circumference / Math.PI / 2} stroke={colors.accent} strokeDasharray={[length, circumference]} strokeLinecap="round" strokeWidth={(stroke * 32) / size} />
        </svg.Svg>
      </Animated.View>
      )}
    </View>
  );
}
