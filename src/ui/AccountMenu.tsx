import { Avatar, Button, Menu, type MenuEntry } from '@xdev-asia/ui';
import { useEffect, useRef, useState } from 'react';
import { actions } from '../editor/actions';
import { cloud, useCloud } from '../cloud';
import { useT } from '../i18n';
import { statusText } from './CloudFiles';

/**
 * The account in the top bar: "Sign in" (xDev ID), or the avatar with its menu (the cloud diagrams, save to the
 * cloud, sign out). Nothing where no cloud answers.
 */
export function AccountMenu() {
  const tr = useT();
  const { available, user, reauth, current, status, offline } = useCloud();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  if (!available) return null;

  if (!user || reauth) {
    return (
      <Button variant={reauth ? 'secondary' : 'ghost'} size="sm" icon="cloud" onClick={() => cloud.signIn()} title={tr(reauth ? 'cloud.reauthHint' : 'cloud.signInHint')}>
        {tr(reauth ? 'cloud.signInAgain' : 'cloud.signIn')}
      </Button>
    );
  }

  const display = user.name || user.email;
  const items: MenuEntry[] = [
    { type: 'group', label: user.email },
    { label: tr('cloud.diagrams'), onSelect: () => window.dispatchEvent(new Event('xdraw:show-files')) },
    current
      ? { label: tr('cloud.syncNow'), onSelect: () => void cloud.save() }
      : { label: tr('cloud.saveCurrent'), onSelect: () => void actions.saveToCloud() },
    { type: 'separator' },
    { label: tr('cloud.signOut'), danger: true, onSelect: () => void cloud.signOut() },
  ];
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <span className="account" ref={wrap}>
      <button
        ref={trigger} type="button" className="account-trigger" aria-haspopup="menu" aria-expanded={open}
        title={`${display}${current ? ` · ${statusText(tr, status, offline)}` : ''}`}
        aria-label={tr('cloud.account', { name: display })}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Avatar name={display} size="sm" />
        {(offline || status === 'error') && <span className="account-badge" aria-hidden />}
      </button>
      {open && (
        <div className="account-pop">
          <Menu items={items} label={tr('cloud.account', { name: display })} onClose={close} onAction={() => setOpen(false)} />
        </div>
      )}
    </span>
  );
}
