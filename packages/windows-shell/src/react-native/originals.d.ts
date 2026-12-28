// React Native Windows' own files, by the name that Spark's Metro configuration gives them.
declare module "@legendapp/spark/react-native-windows/Libraries/Core/RawEventEmitter" {
  interface RawEvent { eventName: string; nativeEvent: any }
  const RawEventEmitter: { addListener(name: string, listener: (event: RawEvent) => void): { remove(): void }; emit(name: string, event: object): void };
  export default RawEventEmitter;
}
