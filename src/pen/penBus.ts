// Tura Kalem — görüntüleyicinin araç çubuğundaki komutların kaleme ulaştığı yol (bölge kopyala, yapıştır)
// Yan yana iki belge açıkken her belgenin kendi kalemi vardır: komutlar belge kimliğiyle yönlendirilir.
// SPDX-License-Identifier: AGPL-3.0-or-later
export interface PenCommands {
  copyArea?: () => void;
  paste?: () => void;
}
export const penBus = new Map<string, PenCommands>();
