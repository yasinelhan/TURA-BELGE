// Tura Belge — yan yana iki belge: hangi bölmenin etkin olduğu (klavye kısayolları yalnızca orada çalışsın)
// SPDX-License-Identifier: AGPL-3.0-or-later
let active: HTMLElement | null = null;

/** Bölmeye dokunulunca / odaklanınca çağrılır; tek belge açıkken null */
export function setActivePane(el: HTMLElement | null) {
  active = el;
}

/** Bu öğe etkin bölmenin içinde mi (tek belge açıkken hep evet) */
export function isActivePane(el: Element | null | undefined): boolean {
  return !active || !active.isConnected || !el || active.contains(el);
}
