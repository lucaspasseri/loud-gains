import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { microphoneError } from "../whisper";
import s from "./journal.module.css";

type Action = "ready" | "type" | "close";

export default function MicrophoneHelp({
  onDismiss,
}: {
  onDismiss: (action: Action) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  function dismiss(action: Action) {
    dialog.current?.close();
    onDismiss(action);
  }
  async function retry() {
    if (checking) return;
    setChecking(true);
    setMessage("Checking microphone…");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // The permission prompt can outlive this dialog.
      stream.getTracks().forEach((track) => track.stop());
      if (dialog.current?.open) dismiss("ready");
    } catch (error) {
      if (!dialog.current?.open) return;
      const reason = microphoneError(error);
      setMessage(
        reason === "not-allowed"
          ? "Still blocked. Check the settings above or type instead."
          : reason,
      );
      setChecking(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className={s.micHelp}
      aria-labelledby="mic-title"
      aria-describedby="mic-description"
      onCancel={(e) => {
        e.preventDefault();
        dismiss("close");
      }}
    >
      <button
        aria-label="Close microphone help"
        onClick={() => dismiss("close")}
      >
        <X />
      </button>
      <h2 id="mic-title">Microphone help</h2>
      <p id="mic-description">
        Your browser or iOS controls microphone access. If you opened this link
        inside another app, open the same URL directly in Safari.
      </p>
      <details>
        <summary>Safari on iPhone</summary>
        <p>
          Tap the Page Menu beside the address bar → Website Settings →
          Microphone. Choose Ask or Allow.
        </p>
      </details>
      <details>
        <summary>Chrome on iPhone</summary>
        <p>
          In iPhone Settings → Apps → Chrome, turn on Microphone. In Chrome, tap
          the microphone or camera icon beside the address bar if shown and
          allow microphone access for this site.
        </p>
      </details>
      <details>
        <summary>Other browsers</summary>
        <p>
          Open this site’s permissions beside the address bar and allow the
          microphone. Check that your device lets the browser use it too.
        </p>
      </details>
      <p role="status">
        {message || "Retry checks access without recording or uploading."}
      </p>
      <button className={s.retry} disabled={checking} onClick={retry}>
        Try microphone again
      </button>
      <button className={s.type} onClick={() => dismiss("type")}>
        Type instead
      </button>
    </dialog>
  );
}
