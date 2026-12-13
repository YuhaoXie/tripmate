// Small shared UI pieces.
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import { C } from "./theme";

export function Btn(p: { title: string; onPress?: () => void; kind?: "pri" | "acc" | "plain"; small?: boolean; disabled?: boolean; busy?: boolean; style?: StyleProp<ViewStyle> }) {
  const bg = p.kind === "pri" ? C.ink : p.kind === "acc" ? C.accent : C.panel;
  const fg = p.kind === "pri" || p.kind === "acc" ? "#fff" : C.ink;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={p.disabled || p.busy}
      onPress={p.onPress}
      style={({ pressed }) => [
        s.btn,
        p.small && s.btnSm,
        { backgroundColor: bg, borderColor: p.kind ? bg : C.line, opacity: p.disabled ? 0.45 : pressed ? 0.8 : 1 },
        p.style,
      ]}>
      {p.busy ? <ActivityIndicator color={fg} size="small" /> : null}
      <Text style={[s.btnT, p.small && { fontSize: 14 }, { color: fg }]}>{p.title}</Text>
    </Pressable>
  );
}

export function Chip(p: { label: string; on?: boolean; color?: string; onPress?: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: !!p.on }} onPress={p.onPress} style={[s.chip, p.on && { backgroundColor: C.ink, borderColor: C.ink }]}>
      {p.color ? <View style={[s.dot, { backgroundColor: p.color }]} /> : null}
      <Text style={[s.chipT, p.on && { color: "#fff" }]}>{p.label}</Text>
    </Pressable>
  );
}

export function Seg<T extends string>(p: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <View style={s.seg}>
      {p.options.map(([v, l]) => (
        <Pressable key={v} accessibilityRole="button" accessibilityState={{ selected: p.value === v }} onPress={() => p.onChange(v)} style={[s.segB, p.value === v && { backgroundColor: C.ink }]}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[s.segT, p.value === v && { color: "#fff" }]}>{l}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Field(p: TextInputProps & { label?: string }) {
  const { label, style, ...rest } = p;
  return (
    <View style={{ gap: 4 }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <TextInput placeholderTextColor="#9A9DA4" {...rest} style={[s.input, style]} />
    </View>
  );
}

export const Card = (p: { children: ReactNode; style?: StyleProp<ViewStyle> }) => <View style={[s.card, p.style]}>{p.children}</View>;
export const Badge = (p: { text: string; color?: string }) => (
  <View style={[s.badge, { backgroundColor: p.color || C.ink }]}>
    <Text style={s.badgeT}>{p.text}</Text>
  </View>
);
export const Dot = (p: { color: string; size?: number }) => <View style={{ width: p.size || 10, height: p.size || 10, borderRadius: 99, backgroundColor: p.color }} />;

export const s = StyleSheet.create({
  btn: { minHeight: 44, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  btnSm: { minHeight: 36, paddingHorizontal: 12, borderRadius: 10 },
  btnT: { fontSize: 16, fontWeight: "600" },
  chip: { minHeight: 36, paddingHorizontal: 12, borderRadius: 99, borderWidth: 1, borderColor: C.line, backgroundColor: C.panel, flexDirection: "row", alignItems: "center", gap: 6 },
  chipT: { fontSize: 14, color: C.ink },
  dot: { width: 9, height: 9, borderRadius: 9 },
  seg: { flexDirection: "row", backgroundColor: C.soft, borderRadius: 12, padding: 3 },
  segB: { flex: 1, minHeight: 38, borderRadius: 9, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  segT: { fontSize: 14, color: C.ink, fontWeight: "500" },
  label: { fontSize: 13, color: C.mute },
  input: { minHeight: 46, borderWidth: 1, borderColor: C.line, borderRadius: 12, paddingHorizontal: 12, fontSize: 16, color: C.ink, backgroundColor: C.panel },
  card: { backgroundColor: C.panel, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 14 },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 99, alignSelf: "flex-start" },
  badgeT: { color: "#fff", fontSize: 12, fontWeight: "600" },
  h1: { fontSize: 28, fontWeight: "700", color: C.ink },
  h2: { fontSize: 19, fontWeight: "700", color: C.ink },
  body: { fontSize: 15, color: C.ink, lineHeight: 22 },
  small: { fontSize: 13, color: C.mute, lineHeight: 19 },
});
