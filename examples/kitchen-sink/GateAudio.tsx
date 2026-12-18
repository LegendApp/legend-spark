import { getAppContext } from "@legendapp/spark/app";
import { createAudioPlayer, createMediaSession, useAudioPlayer } from "@legendapp/spark/audio";
import { SparkError } from "@legendapp/spark/contracts";
import { getDirectory, remove, writeBytes } from "@legendapp/spark/files";
import { useEffect, useState } from "react";
import { Text } from "react-native";

// One second of mono, 16-bit PCM at 8 kHz. No microphone, network or audible playback.
function silence() {
  const wav = new Uint8Array(44 + 16000);
  const header = new DataView(wav.buffer);
  const tag = (offset: number, value: string) => wav.set([...value].map(char => char.charCodeAt(0)), offset);
  tag(0, "RIFF");
  header.setUint32(4, wav.length - 8, true);
  tag(8, "WAVEfmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, 8000, true);
  header.setUint32(28, 16000, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  tag(36, "data");
  header.setUint32(40, wav.length - 44, true);
  return wav;
}

async function prepare() {
  if ((await getAppContext()).launch.instance !== "test-driver") throw new Error("Requires a driver session");
  const uri = `${await getDirectory("temp")}/silence-${Date.now()}.wav`;
  await writeBytes(uri, silence());
  try {
    const player = await createAudioPlayer({ uri });
    try {
      await player.setVolume(0);
      const status = await player.getStatus();
      if (status.playing || status.volume !== 0 || Math.abs(status.duration - 1) > 0.01) throw new Error(JSON.stringify(status));
    } finally { await player.remove(); }
    const session = await createMediaSession({ commands: [], playbackState: "stopped", onCommand() {} });
    try { await session.update({ duration: 1, position: 0.5 }); } finally { await session.remove(); }
    try { await session.update({ position: 0 }); throw new Error("Removed session accepted an update"); }
    catch (error) { if (!(error instanceof SparkError && error.code === "E_CLOSED")) throw error; }
    return uri;
  } catch (error) { await remove(uri); throw error; }
}

function HookPlayer({ uri }: { uri: string }) {
  const state = useAudioPlayer({ uri });
  const [result, setResult] = useState("loading");
  useEffect(() => {
    if (state.status === "loading") return;
    async function verify() {
      try {
        if (state.status === "error") throw state.error;
        if (state.status !== "ready") return;
        const status = await state.player.getStatus();
        if (status.playing || Math.abs(status.duration - 1) > 0.01) throw new Error(JSON.stringify(status));
      } finally { await remove(uri); }
    }
    void verify().then(() => setResult("passed"), error => setResult(String(error)));
  }, [state, uri]);
  return <Text testID={result === "passed" ? "infra-audio-passed" : "infra-audio-status"}>{result}</Text>;
}

export function GateAudio() {
  const [uri, setUri] = useState<string>();
  const [message, setMessage] = useState("Preparing audio");
  useEffect(() => { void prepare().then(setUri, error => setMessage(String(error))); }, []);
  return uri ? <HookPlayer uri={uri} /> : <Text>{message}</Text>;
}
