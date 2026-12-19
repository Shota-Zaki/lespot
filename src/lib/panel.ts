/**
 * 画面のパネルの種類。'closed' は何も開いていない。
 * App の状態（src/app/viewState.ts）と、パネルの位置を測るフック（src/hooks/）の両方が使うので、
 * フックが src/app/ を import しないよう、型だけをここに置く。
 */
export type Panel = 'closed' | 'results' | 'place' | 'info' | 'submission';
