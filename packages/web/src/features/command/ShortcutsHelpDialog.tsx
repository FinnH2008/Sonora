import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon, KeyboardIcon } from '../../components/StudioIcons.js';
import { IconButton } from '../../design-system/components.js';

export interface ShortcutsHelpDialogProps {
  open: boolean;
  onClose: () => void;
}

interface ShortcutRow {
  keys: readonly string[];
  description: string;
}

interface ShortcutGroup {
  title: string;
  items: readonly ShortcutRow[];
}

const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: 'Navigation & Studio',
    items: [
      {
        keys: ['⌘ K', 'Strg + K'],
        description:
          'Befehlspalette öffnen (Suche, Presets, Navigation & Party-Code)',
      },
      {
        keys: ['⌘ B', 'Strg + B'],
        description: 'Studio-Seitenleiste ein- oder ausklappen',
      },
      {
        keys: ['?'],
        description: 'Diese Tastenkürzel-Übersicht anzeigen',
      },
      {
        keys: ['Esc'],
        description: 'Aktiven Dialog, Menü oder Vollbildplayer schließen',
      },
    ],
  },
  {
    title: 'Wiedergabe (außerhalb von Eingabefeldern)',
    items: [
      {
        keys: ['Leertaste'],
        description: 'Aktuellen Titel abspielen oder pausieren',
      },
      {
        keys: ['M'],
        description: 'Ton stummschalten oder wieder einschalten',
      },
      {
        keys: ['←', '→'],
        description: '5 Sekunden im Titel zurück- oder vorspulen',
      },
    ],
  },
  {
    title: 'Studio-EQ & Tab-Leisten',
    items: [
      {
        keys: ['↑', '↓', '←', '→'],
        description:
          'Klangpunkt im Studio-EQ feinjustieren (bei fokussierter EQ-Bühne)',
      },
      {
        keys: ['Pos1'],
        description: 'Aktuellen EQ-Regler auf Ausgangswert zurücksetzen',
      },
      {
        keys: ['←', '→'],
        description: 'Zwischen fokussierten Tabs wechseln',
      },
    ],
  },
];

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  );
}

export function ShortcutsHelpDialog({
  open,
  onClose,
}: ShortcutsHelpDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const titleId = useId();

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const timer = window.setTimeout(() => {
      if (!dialogRef.current) return;
      const focusable = getFocusableElements(dialogRef.current);
      if (focusable[0]) focusable[0].focus();
      else dialogRef.current.focus();
    }, 0);

    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      const modals = document.querySelectorAll('[aria-modal="true"]');
      if (
        modals.length > 0 &&
        modals[modals.length - 1] !== dialogRef.current
      ) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = getFocusableElements(dialogRef.current);
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!first || !last) return;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown, true);
      previousFocusRef.current?.focus();
    };
  }, [open]);

  if (!open) return null;

  const dialogNode = (
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/65 backdrop-blur-md p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="w-full max-w-xl rounded-3xl border border-[var(--sn-border-strong)] bg-[var(--sn-bg-elevated)] p-5 sm:p-6 shadow-2xl space-y-5 focus:outline-none"
      >
        <div className="sn-hairline-b flex items-center justify-between gap-3 pb-3.5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--sn-accent-soft)] text-[var(--sn-accent)]">
              <KeyboardIcon className="w-5 h-5" />
            </span>
            <div>
              <h2
                id={titleId}
                className="text-base font-bold text-[var(--sn-text-primary)]"
              >
                Tastenkürzel im Studio
              </h2>
              <p className="text-xs text-[var(--sn-text-muted)]">
                Schnelle Bedienung für Desktop &amp; Studio-EQ
              </p>
            </div>
          </div>
          <IconButton label="Tastenkürzel schließen" onClick={onClose}>
            <CloseIcon className="w-4 h-4" />
          </IconButton>
        </div>

        <div className="max-h-[65dvh] overflow-y-auto space-y-5 pr-1">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.title} className="space-y-2.5">
              <h3 className="sn-eyebrow">{group.title}</h3>
              <ul className="divide-y divide-[var(--sn-border-subtle)] rounded-2xl border border-[var(--sn-border-subtle)] bg-[var(--sn-bg-surface)]">
                {group.items.map((row) => (
                  <li
                    key={row.description}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"
                  >
                    <span className="text-xs sm:text-[13px] text-[var(--sn-text-secondary)]">
                      {row.description}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {row.keys.map((keyLabel) => (
                        <kbd
                          key={keyLabel}
                          className="rounded-lg border border-[var(--sn-border-strong)] bg-[var(--sn-bg-interactive)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--sn-text-primary)]"
                        >
                          {keyLabel}
                        </kbd>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(dialogNode, document.body)
    : dialogNode;
}
