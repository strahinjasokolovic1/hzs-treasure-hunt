import { memo } from 'react';
import { characterById } from './characters';
import { spriteUrl } from './spriteUrl';

type Props = {
  characterId: number;
  /** Samo glava (portret na ekranu za izbor). */
  portrait?: boolean;
  className?: string;
  alt?: string;
};

export const Sprite = memo(function Sprite({ characterId, portrait, className, alt = '' }: Props) {
  return (
    <img
      className={className}
      src={spriteUrl(characterId, portrait ? (characterById(characterId).portrait ?? [0, 12]) : undefined)}
      alt={alt}
      draggable={false}
      style={{ imageRendering: 'pixelated', aspectRatio: portrait ? '16 / 12' : '16 / 20' }}
    />
  );
});
