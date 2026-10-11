import { useCallback, useEffect, useRef, useState } from "react";

const INTRO_TEXT =
  "I'm listening. Talk me through the setup — for example: a G X five feeds a one inch line into the dryer, then a filter, then the tank.";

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
  const cbRef = useRef(onUtterance);
  cbRef.current = onUtterance;

  useEffect(() => {
    const w = window as any;
    setSupported(!!(w.SpeechRecognition || w.webkitSpeechRecognition));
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

  const stop = useCallback(() => {
    wantRef.current = false;
    if (timerRef.current) clearTimeout(timerRef.current);
    flush();
    try { recRef.current?.stop(); } catch { /* ignore */ }
    setListening(false);
  }, [flush]);

  useEffect(() => () => { wantRef.current = false; try { recRef.current?.abort(); } catch { /* ignore */ } }, []);

  return { supported, listening, interim, start, stop, toggle: () => (listening ? stop() : start()) };
}
