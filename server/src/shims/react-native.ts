// Server stand-in for the bits of react-native the shared planning code touches.
export const Platform = { OS: "server" as string, select: (o: any) => o.default };
export const AppState = { currentState: "active" as string, addEventListener: (_e: string, _f: (s: string) => void) => ({ remove() {} }) };
export const Linking = { openURL: async (_u: string) => {}, canOpenURL: async (_u: string) => false };
export default { Platform, AppState, Linking };
