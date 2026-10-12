import { useCallback, useEffect, useRef, useState } from "react";

const INTRO_TEXT = "Hello, I'm listening.";

/** Prefer an American English voice for the spoken intro. */
function pickUsVoice(synth: SpeechSynthesis) {
  const voices = synth.getVoices();
  const us = voices.filter((v) => /^en[-_]US/i.test(v.lang || ""));
  const preferred = [
    "Samantha",
    "Ava",
    "Allison",
    "Google US English",
    "Microsoft Aria",
    "Microsoft Jenny",
    "Microsoft Zira",
  ];
  for (const name of preferred) {
    const hit = us.find((v) => v.name.includes(name));
    if (hit) return hit;
  }
  return us[0] || voices.find((v) => /^en/i.test(v.lang || "")) || null;
}


/** Web Speech API with interim results; auto-sends after ~1s of silence. */
export function useSpeech(onUtterance: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [intro, setIntro] = useState(false);
  const [interim, setInterim] = useState("");
  const recRef = useRef<any>(null);
  const wantRef = useRef(false);
  const finalRef = useRef("");
  const interimRef = useRef("");
  const ignoreRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const introTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelRef = useRef(false);
  const cbRef = useRef(onUtterance);
  cbRef.current = onUtterance;

  useEffect(() => {
    const w = window as any;
    setSupported(!!(w.SpeechRecognition || w.webkitSpeechRecognition));
    // Kick off voice loading so an American voice is ready when the mic is used.
    window.speechSynthesis?.getVoices();
  }, []);


  const flush = useCallback(() => {
    const text = (finalRef.current + " " + interimRef.current).trim();
    finalRef.current = "";
    interimRef.current = "";
    setInterim("");
    if (text) {
      cbRef.current(text);
      ignoreRef.current = true; // drop late results for this utterance
      try { recRef.current?.stop(); } catch { /* ignore */ }
    }
  }, []);

  const beginRecognition = useCallback(() => {
    const w = window as any;
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";
    rec.onresult = (e: any) => {
      if (ignoreRef.current) return;
      let fin = "";
      let int = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) fin += t;
        else int += t;
      }
      finalRef.current += fin;
      interimRef.current = int;
      setInterim((finalRef.current + " " + int).trim());
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(flush, 1000);
    };
    rec.onerror = (e: any) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        wantRef.current = false;
        setListening(false);
      }
    };
    rec.onend = () => {
      if (recRef.current !== rec) return; // superseded by a newer session
      ignoreRef.current = false;
      if (wantRef.current) {
        try { rec.start(); } catch { /* ignore */ }
      } else setListening(false);
    };
    recRef.current = rec;
    wantRef.current = true;
    ignoreRef.current = false;
    rec.start();
    setListening(true);
  }, [flush]);

  /** Speak `text` with the mic closed, then (re)open the mic. */
  const sayThenListen = useCallback((text: string) => {
    const synth = window.speechSynthesis;
    wantRef.current = false;
    if (timerRef.current) clearTimeout(timerRef.current);
    finalRef.current = "";
    interimRef.current = "";
    setInterim("");
    const old = recRef.current;
    recRef.current = null;
    try { old?.abort(); } catch { /* ignore */ }
    setListening(false);
    if (!synth) { beginRecognition(); return; }
    setIntro(true);
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.05;
    utter.lang = "en-US";
    try { const v = pickUsVoice(synth); if (v) utter.voice = v; } catch { /* default voice */ }
    let opened = false;
    const open = () => {
      if (opened) return;
      opened = true;
      if (introTimerRef.current) clearTimeout(introTimerRef.current);
      setIntro(false);
      if (!cancelRef.current) beginRecognition();
    };
    cancelRef.current = false;
    utter.onend = open;
    utter.onerror = open;
    introTimerRef.current = setTimeout(open, 9000);
    synth.speak(utter);
  }, [beginRecognition]);

  /** Speak a line without listening afterwards. */
  const say = useCallback((text: string) => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "en-US";
    try { const v = pickUsVoice(synth); if (v) utter.voice = v; } catch { /* default voice */ }
    synth.speak(utter);
  }, []);

  const start = useCallback(() => {
    if (listening || intro) return;
    // Play a short spoken intro first so the caller hears a cue and the mic
    // only opens afterwards — no clipped first words.
    const synth = window.speechSynthesis;
    if (!synth) {
      beginRecognition();
      return;
    }
    setIntro(true);
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(INTRO_TEXT);
    utter.rate = 1.05;
    utter.lang = "en-US";
    try {
      const voice = pickUsVoice(synth);
      if (voice) utter.voice = voice;
    } catch { /* voice list unusable — fall back to the browser's default */ }


    let opened = false;
    const open = () => {
      if (opened) return;
      opened = true;
      if (introTimerRef.current) clearTimeout(introTimerRef.current);
      setIntro(false);
      if (wantRef.current !== false) beginRecognition();
    };
    wantRef.current = true;
    cancelRef.current = false;
    utter.onend = open;
    utter.onerror = open;
    // Fallback in case onend never fires.
    introTimerRef.current = setTimeout(open, 9000);
    synth.speak(utter);
  }, [beginRecognition, listening, intro]);

  const stop = useCallback(() => {
    wantRef.current = false;
    cancelRef.current = true;
    if (timerRef.current) clearTimeout(timerRef.current);
    if (introTimerRef.current) clearTimeout(introTimerRef.current);
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    setIntro(false);
    flush();
    try { recRef.current?.stop(); } catch { /* ignore */ }
    setListening(false);
  }, [flush]);

  useEffect(() => () => {
    wantRef.current = false;
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    try { recRef.current?.abort(); } catch { /* ignore */ }
  }, []);

  const active = listening || intro;
  return { supported, listening, intro, interim, start, stop, sayThenListen, say, toggle: () => (active ? stop() : start()) };
}
