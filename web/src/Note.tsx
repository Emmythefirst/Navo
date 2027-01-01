import { type FormEvent, useState } from 'react';
import { captain } from './me.ts';

interface Props {
  about: string;
  /** the words on the button that opens it */
  ask: string;
  label: string;
  signedIn: boolean;
  onFind: () => void;
}

/** A few words to us: an app to add, or something that is wrong. */
export function Note({ about, ask, label, signedIn, onFind }: Props) {
  const [step, setStep] = useState<'shut' | 'open' | 'sending' | 'sent'>('shut');
  const [words, setWords] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setStep('sending');
    const wrong = await captain.note(about, words);
    setProblem(wrong);
    setStep(wrong ? 'open' : 'sent');
  };
  if (step === 'sent') return <p className="sent" role="status">Thank you. We read every one.</p>;
  if (step === 'shut') return <button className="link" onClick={() => setStep('open')}>{ask}</button>;
  if (!signedIn) return <p className="sent">To write to us, <button className="link" onClick={onFind}>sign in with Pi first</button>.</p>;
  return (
    <form className="write" onSubmit={(e) => void send(e)}>
      <label>{label}<textarea value={words} onChange={(e) => setWords(e.target.value)} maxLength={500} rows={3} required autoFocus /></label>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <button className="more" disabled={step === 'sending' || !words.trim()}>{step === 'sending' ? 'Sending…' : 'Send'}</button>
    </form>
  );
}
