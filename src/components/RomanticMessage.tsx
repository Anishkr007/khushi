import { useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Pencil } from 'lucide-react';

interface RomanticMessageProps {
  visible: boolean;
  message: string;
  subtitle: string;
  onChangeMessage: (msg: string) => void;
  onChangeSubtitle: (sub: string) => void;
}

export function RomanticMessage({
  visible,
  message,
  subtitle,
  onChangeMessage,
  onChangeSubtitle,
}: RomanticMessageProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftMsg, setDraftMsg] = useState(message);
  const [draftSub, setDraftSub] = useState(subtitle);

  if (!visible) return null;

  const handleSave = () => {
    onChangeMessage(draftMsg.trim() || message);
    onChangeSubtitle(draftSub.trim());
    setIsEditing(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
      className="group relative mx-auto mt-5 flex max-w-xl flex-col items-center px-4 text-center"
    >
      {isEditing ? (
        <div className="flex w-full flex-col items-center gap-2.5 rounded-xl border border-white/10 bg-zinc-950/90 p-3.5 backdrop-blur-md">
          <input
            type="text"
            value={draftMsg}
            onChange={(e) => setDraftMsg(e.target.value)}
            maxLength={120}
            placeholder="Write a message..."
            className="font-editorial w-full bg-transparent text-center text-lg italic text-white outline-none placeholder:text-zinc-600 sm:text-xl"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSave();
              if (e.key === 'Escape') setIsEditing(false);
            }}
          />
          <div className="flex w-full items-center gap-2 border-t border-white/[0.06] pt-2">
            <input
              type="text"
              value={draftSub}
              onChange={(e) => setDraftSub(e.target.value)}
              maxLength={60}
              placeholder="Optional signature or date..."
              className="font-mono-tech flex-1 bg-transparent text-center text-[11px] tracking-[0.18em] text-zinc-400 uppercase outline-none placeholder:text-zinc-700"
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSave();
                if (e.key === 'Escape') setIsEditing(false);
              }}
            />
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/10 px-2.5 py-1 font-mono-tech text-[10px] tracking-wider text-white uppercase transition hover:bg-white/20"
            >
              <Check className="h-3 w-3" />
              Save
            </button>
          </div>
        </div>
      ) : (
        <div className="relative flex flex-col items-center">
          <p className="font-editorial text-xl leading-snug italic tracking-wide text-zinc-200 sm:text-2xl">
            “{message}”
          </p>
          {subtitle && (
            <span className="font-mono-tech mt-1.5 text-[10px] tracking-[0.26em] text-zinc-500 uppercase">
              {subtitle}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setDraftMsg(message);
              setDraftSub(subtitle);
              setIsEditing(true);
            }}
            title="Customize message"
            className="font-mono-tech mt-2 inline-flex items-center gap-1.5 rounded-full border border-white/[0.06] bg-white/[0.03] px-2.5 py-0.5 text-[10px] tracking-wider text-zinc-500 opacity-70 transition hover:border-white/15 hover:text-zinc-200 sm:opacity-0 sm:group-hover:opacity-100"
          >
            <Pencil className="h-2.5 w-2.5" />
            Customize note
          </button>
        </div>
      )}
    </motion.div>
  );
}
