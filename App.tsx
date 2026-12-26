import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform,
  SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TextInput,
  TouchableOpacity, View
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Speech from "expo-speech";
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent
} from "expo-speech-recognition";

type Message = { id: string; role: "user" | "assistant"; text: string; time: number };
type Screen = "chat" | "history" | "settings";

const HISTORY_KEY = "javis_history_v1";
const KEY_KEY = "javis_gemini_key";
const LANG_KEY = "javis_language";
const VOICE_KEY = "javis_voice";

const palette = {
  bg: "#070B14", panel: "#101827", panel2: "#162236",
  line: "#26364D", cyan: "#55DDF5", blue: "#398BFF",
  text: "#F2F7FF", muted: "#91A3BA", user: "#173B5A",
  danger: "#FF6B78", green: "#68E0B2"
};

export default function App() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [language, setLanguage] = useState<"en-US" | "si-LK">("en-US");
  const [voiceOn, setVoiceOn] = useState(true);
  const [screen, setScreen] = useState<Screen>("chat");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [draftKey, setDraftKey] = useState("");
  const listRef = useRef<FlatList<Message>>(null);

  useEffect(() => {
    (async () => {
      try {
        const [h, k, l, v] = await Promise.all([
          AsyncStorage.getItem(HISTORY_KEY), AsyncStorage.getItem(KEY_KEY),
          AsyncStorage.getItem(LANG_KEY), AsyncStorage.getItem(VOICE_KEY)
        ]);
        if (h) setMessages(JSON.parse(h));
        if (k) { setApiKey(k); setDraftKey(k); }
        if (l === "si-LK") setLanguage("si-LK");
        if (v === "false") setVoiceOn(false);
      } catch { /* Keep the app usable if local storage is unavailable. */ }
    })();
  }, []);

  useEffect(() => {
    AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(messages)).catch(() => {});
  }, [messages]);

  useSpeechRecognitionEvent("start", () => setListening(true));
  useSpeechRecognitionEvent("end", () => setListening(false));
  useSpeechRecognitionEvent("result", (event: any) => {
    const transcript = event.results?.[0]?.transcript;
    if (transcript) setInput(transcript);
  });
  useSpeechRecognitionEvent("error", (event: any) => {
    setListening(false);
    Alert.alert("Voice input", event.message || "Speech recognition could not start. Check microphone permission and speech services.");
  });

  const speak = (text: string) => {
    if (!voiceOn) return;
    Speech.stop();
    Speech.speak(text, { language, rate: 0.95, pitch: 1.0 });
  };

  const send = async () => {
    const prompt = input.trim();
    if (!prompt || busy) return;
    if (!apiKey.trim()) {
      Alert.alert("Gemini API key needed", "Open Settings and add your Gemini API key first.");
      setScreen("settings");
      return;
    }
    const userMessage: Message = {
      id: String(Date.now()), role: "user", text: prompt, time: Date.now()
    };
    const updated = [...messages, userMessage];
    setMessages(updated);
    setInput("");
    setBusy(true);
    try {
      const contents = updated.slice(-20).map(m => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.text }]
      }));
      const response = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + encodeURIComponent(apiKey.trim()),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text:
              "You are Javis, a helpful, friendly personal AI assistant. Reply in " +
              (language === "si-LK" ? "Sinhala" : "English") +
              " unless the user asks otherwise. Be clear, practical, and concise. Never claim to perform actions on the phone that you cannot actually perform."
            }] },
            contents,
            generationConfig: { temperature: 0.7, maxOutputTokens: 1024 }
          })
        }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Gemini request failed (" + response.status + ")");
      const answer = data.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("").trim();
      if (!answer) throw new Error("Javis did not receive a text response. Please try again.");
      const assistantMessage: Message = {
        id: String(Date.now() + 1), role: "assistant", text: answer, time: Date.now()
      };
      setMessages(current => [...current, assistantMessage]);
      speak(answer);
    } catch (error: any) {
      const message = error?.message || "Something went wrong.";
      Alert.alert("Javis connection", message);
    } finally {
      setBusy(false);
    }
  };

  const startListening = async () => {
    try {
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) {
        Alert.alert("Microphone permission", "Allow microphone access in Android settings to use voice input.");
        return;
      }
      ExpoSpeechRecognitionModule.start({
        lang: language,
        interimResults: true,
        maxAlternatives: 1
      });
    } catch (error: any) {
      Alert.alert("Voice input unavailable", error?.message || "Speech recognition is not available on this device.");
    }
  };

  const saveSettings = async () => {
    const clean = draftKey.trim();
    await Promise.all([
      AsyncStorage.setItem(KEY_KEY, clean),
      AsyncStorage.setItem(LANG_KEY, language),
      AsyncStorage.setItem(VOICE_KEY, String(voiceOn))
    ]);
    setApiKey(clean);
    Alert.alert("Settings saved", "Your preferences are saved on this device.");
    setScreen("chat");
  };

  const clearHistory = () => Alert.alert("Clear conversation?", "This permanently clears the saved chat on this device.", [
    { text: "Cancel", style: "cancel" },
    { text: "Clear", style: "destructive", onPress: () => setMessages([]) }
  ]);

  const Header = () => (
    <View style={styles.header}>
      <View style={styles.logo}><Text style={styles.logoText}>J</Text></View>
      <View style={{ flex: 1 }}>
        <Text style={styles.brand}>JAVIS <Text style={styles.brandAI}>AI</Text></Text>
        <View style={styles.statusRow}><View style={styles.dot} /><Text style={styles.status}>PERSONAL ASSISTANT</Text></View>
      </View>
      <TouchableOpacity style={styles.headerButton} onPress={() => setScreen("settings")} accessibilityLabel="Settings">
        <Text style={styles.headerIcon}>⚙</Text>
      </TouchableOpacity>
    </View>
  );

  const Nav = () => (
    <View style={styles.nav}>
      {(["chat", "history", "settings"] as Screen[]).map((item) => (
        <TouchableOpacity key={item} onPress={() => setScreen(item)} style={[styles.navItem, screen === item && styles.navActive]}>
          <Text style={[styles.navText, screen === item && styles.navTextActive]}>
            {item === "chat" ? "◉  ASSISTANT" : item === "history" ? "◷  HISTORY" : "⚙  SETTINGS"}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );

  const renderMessage = ({ item }: { item: Message }) => (
    <View style={[styles.messageRow, item.role === "user" && styles.userRow]}>
      {item.role === "assistant" && <View style={styles.avatar}><Text style={styles.avatarText}>J</Text></View>}
      <View style={[styles.bubble, item.role === "user" ? styles.userBubble : styles.aiBubble]}>
        <Text style={styles.sender}>{item.role === "user" ? "YOU" : "JAVIS"}</Text>
        <Text selectable style={styles.messageText}>{item.text}</Text>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" backgroundColor={palette.bg} />
      <Header />
      <Nav />
      {screen === "chat" && (
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          {messages.length === 0 ? (
            <ScrollView contentContainerStyle={styles.welcome}>
              <View style={styles.orbOuter}><View style={styles.orbInner}><Text style={styles.orbJ}>J</Text></View></View>
              <Text style={styles.welcomeTitle}>At your service.</Text>
              <Text style={styles.welcomeSub}>I'm Javis, your personal AI assistant. Ask me anything.</Text>
              <View style={styles.chips}>
                {["Tell me about yourself", "Help me plan my day", "Explain something interesting"].map(s => (
                  <TouchableOpacity key={s} style={styles.chip} onPress={() => setInput(s)}>
                    <Text style={styles.chipText}>{s}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {!apiKey && <Text style={styles.hint}>Add your Gemini API key in Settings to begin.</Text>}
            </ScrollView>
          ) : (
            <FlatList ref={listRef} data={messages} keyExtractor={m => m.id} renderItem={renderMessage}
              contentContainerStyle={styles.messageList}
              onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })} />
          )}
          {busy && <View style={styles.thinking}><ActivityIndicator color={palette.cyan} /><Text style={styles.thinkingText}>Javis is thinking…</Text></View>}
          <View style={styles.composer}>
            <TouchableOpacity style={[styles.micButton, listening && styles.micActive]} onPress={listening ? () => ExpoSpeechRecognitionModule.stop() : startListening}>
              <Text style={styles.micText}>{listening ? "■" : "🎙"}</Text>
            </TouchableOpacity>
            <TextInput value={input} onChangeText={setInput} placeholder="Message Javis…" placeholderTextColor={palette.muted}
              style={styles.input} multiline maxLength={4000} returnKeyType="send" onSubmitEditing={send} />
            <TouchableOpacity style={[styles.sendButton, (!input.trim() || busy) && styles.disabled]} onPress={send} disabled={!input.trim() || busy}>
              <Text style={styles.sendText}>➤</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.footerNote}>AI can make mistakes. Check important information.</Text>
        </KeyboardAvoidingView>
      )}
      {screen === "history" && (
        <View style={styles.flex}>
          <View style={styles.sectionHeader}><Text style={styles.sectionTitle}>Conversation history</Text>
            <TouchableOpacity onPress={clearHistory}><Text style={styles.clearText}>CLEAR</Text></TouchableOpacity></View>
          {messages.length ? <FlatList data={messages} keyExtractor={m => m.id} renderItem={renderMessage} contentContainerStyle={styles.messageList} /> :
            <Text style={styles.empty}>Your conversations will appear here.</Text>}
        </View>
      )}
      {screen === "settings" && (
        <ScrollView style={styles.flex} contentContainerStyle={styles.settings}>
          <Text style={styles.sectionTitle}>Assistant settings</Text>
          <Text style={styles.label}>GEMINI API KEY</Text>
          <TextInput value={draftKey} onChangeText={setDraftKey} placeholder="Paste your Gemini API key" placeholderTextColor={palette.muted}
            secureTextEntry style={styles.keyInput} autoCapitalize="none" autoCorrect={false} />
          <Text style={styles.help}>Your key is stored locally on this phone. Do not share your APK with a key saved in it.</Text>
          <Text style={styles.label}>RESPONSE LANGUAGE</Text>
          <View style={styles.choiceRow}>
            <TouchableOpacity onPress={() => setLanguage("en-US")} style={[styles.choice, language === "en-US" && styles.choiceSelected]}><Text style={styles.choiceText}>English</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => setLanguage("si-LK")} style={[styles.choice, language === "si-LK" && styles.choiceSelected]}><Text style={styles.choiceText}>සිංහල</Text></TouchableOpacity>
          </View>
          <Text style={styles.label}>VOICE RESPONSES</Text>
          <TouchableOpacity onPress={() => setVoiceOn(!voiceOn)} style={styles.toggleRow}>
            <Text style={styles.choiceText}>Speak Javis replies aloud</Text><Text style={styles.toggle}>{voiceOn ? "ON" : "OFF"}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={saveSettings} style={styles.saveButton}><Text style={styles.saveText}>SAVE SETTINGS</Text></TouchableOpacity>
          <Text style={styles.help}>Voice recognition uses your phone's speech service. Background wake-word listening is not enabled.</Text>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.bg, paddingTop: Platform.OS === "android" ? 8 : 0 },
  flex: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 18, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: palette.line },
  logo: { width: 42, height: 42, borderRadius: 14, backgroundColor: "#15354B", borderWidth: 1, borderColor: palette.cyan, alignItems: "center", justifyContent: "center", marginRight: 12 },
  logoText: { color: palette.cyan, fontSize: 25, fontWeight: "900" },
  brand: { color: palette.text, fontSize: 19, fontWeight: "900", letterSpacing: 3 },
  brandAI: { color: palette.cyan },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 },
  status: { color: palette.muted, fontSize: 9, letterSpacing: 1.5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: palette.green },
  headerButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: palette.panel },
  headerIcon: { color: palette.cyan, fontSize: 22 },
  nav: { flexDirection: "row", padding: 8, gap: 5, borderBottomWidth: 1, borderBottomColor: palette.line },
  navItem: { flex: 1, minHeight: 42, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  navActive: { backgroundColor: palette.panel2 },
  navText: { color: palette.muted, fontSize: 9, fontWeight: "700", letterSpacing: 0.5 },
  navTextActive: { color: palette.cyan },
  welcome: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 26 },
  orbOuter: { width: 154, height: 154, borderRadius: 77, borderWidth: 1, borderColor: "#23617B", alignItems: "center", justifyContent: "center", backgroundColor: "#0C1C2D", marginBottom: 28 },
  orbInner: { width: 116, height: 116, borderRadius: 58, backgroundColor: "#153C55", borderWidth: 2, borderColor: palette.cyan, alignItems: "center", justifyContent: "center" },
  orbJ: { color: palette.cyan, fontSize: 64, fontWeight: "200" },
  welcomeTitle: { color: palette.text, fontSize: 28, fontWeight: "700", textAlign: "center" },
  welcomeSub: { color: palette.muted, fontSize: 14, textAlign: "center", lineHeight: 22, marginTop: 10, maxWidth: 290 },
  chips: { width: "100%", marginTop: 28, gap: 10 },
  chip: { padding: 14, borderRadius: 13, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.panel },
  chipText: { color: palette.text, fontSize: 13 },
  hint: { color: palette.cyan, marginTop: 22, fontSize: 12, textAlign: "center" },
  messageList: { padding: 16, gap: 14 },
  messageRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  userRow: { justifyContent: "flex-end" },
  avatar: { width: 30, height: 30, borderRadius: 10, backgroundColor: "#15354B", alignItems: "center", justifyContent: "center" },
  avatarText: { color: palette.cyan, fontWeight: "900" },
  bubble: { maxWidth: "84%", padding: 13, borderRadius: 15 },
  aiBubble: { backgroundColor: palette.panel, borderTopLeftRadius: 4 },
  userBubble: { backgroundColor: palette.user, borderTopRightRadius: 4 },
  sender: { color: palette.cyan, fontSize: 9, fontWeight: "800", letterSpacing: 1, marginBottom: 6 },
  messageText: { color: palette.text, fontSize: 14, lineHeight: 21 },
  thinking: { flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 18, paddingBottom: 8 },
  thinkingText: { color: palette.muted, fontSize: 12 },
  composer: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: palette.line },
  micButton: { width: 46, height: 46, borderRadius: 15, backgroundColor: palette.panel2, alignItems: "center", justifyContent: "center" },
  micActive: { backgroundColor: "#5A1D2C" },
  micText: { color: palette.cyan, fontSize: 18 },
  input: { flex: 1, maxHeight: 110, minHeight: 46, color: palette.text, backgroundColor: palette.panel, borderRadius: 14, paddingHorizontal: 14, paddingTop: 12, fontSize: 14 },
  sendButton: { width: 46, height: 46, borderRadius: 15, backgroundColor: palette.blue, alignItems: "center", justifyContent: "center" },
  disabled: { opacity: 0.35 },
  sendText: { color: "#FFFFFF", fontSize: 20, fontWeight: "800" },
  footerNote: { color: "#65758B", fontSize: 9, textAlign: "center", paddingBottom: 7 },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 18 },
  sectionTitle: { color: palette.text, fontSize: 20, fontWeight: "700" },
  clearText: { color: palette.danger, fontSize: 11, fontWeight: "800", padding: 10 },
  empty: { color: palette.muted, textAlign: "center", marginTop: 70, padding: 24 },
  settings: { padding: 20, gap: 15 },
  label: { color: palette.cyan, fontSize: 10, fontWeight: "800", letterSpacing: 1.3, marginTop: 12 },
  keyInput: { color: palette.text, backgroundColor: palette.panel, borderWidth: 1, borderColor: palette.line, borderRadius: 12, padding: 14, fontSize: 14 },
  help: { color: palette.muted, fontSize: 11, lineHeight: 17 },
  choiceRow: { flexDirection: "row", gap: 10 },
  choice: { flex: 1, padding: 14, borderRadius: 12, backgroundColor: palette.panel, borderWidth: 1, borderColor: palette.line, alignItems: "center" },
  choiceSelected: { borderColor: palette.cyan, backgroundColor: "#123047" },
  choiceText: { color: palette.text, fontSize: 13, fontWeight: "600" },
  toggleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: palette.panel, borderRadius: 12, padding: 15 },
  toggle: { color: palette.green, fontSize: 12, fontWeight: "900" },
  saveButton: { backgroundColor: palette.blue, padding: 16, alignItems: "center", borderRadius: 13, marginTop: 10 },
  saveText: { color: "#FFFFFF", fontSize: 13, fontWeight: "900", letterSpacing: 1 }
});
