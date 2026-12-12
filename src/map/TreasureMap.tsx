import { useEffect, useMemo, useRef, useState } from 'react';
import { spriteUrl } from '@/characters/spriteUrl';
import { teamName } from '@/characters/characters';
import type { PublicTeam } from '@/lib/types';
import { drawMap, MAP_H, MAP_W, NODES } from './mapArt';
import grob1 from '@/assets/checkpoints/grob1.png';
import grob1Lit from '@/assets/checkpoints/grob1-aktivan.png';
import grob2 from '@/assets/checkpoints/grob2.png';
import grob2Lit from '@/assets/checkpoints/grob2-aktivan.png';
import grob3 from '@/assets/checkpoints/grob3.png';
import grob3Lit from '@/assets/checkpoints/grob3-aktivan.png';
import grob4 from '@/assets/checkpoints/grob4.png';
import grob4Lit from '@/assets/checkpoints/grob4-aktivan.png';
import CHEST from '@/assets/checkpoints/kovceg.png';
import './TreasureMap.scss';

// Checkpointi 1-4 su grobovi sa sajta HZS 2026 (Nagradni fond), svaki sa svojim brojem;
// kad ga vas tim pronadje, grob se upali (verzija sa svetlom). Peti checkpoint je kovceg.
// Sve slike groba su iste velicine (74 x 116), pa se obicna i upaljena poklapaju.
const GRAVES = [
  { idle: grob1, lit: grob1Lit },
  { idle: grob2, lit: grob2Lit },
  { idle: grob3, lit: grob3Lit },
  { idle: grob4, lit: grob4Lit },
];

// Mesta za timove oko checkpointa (u pikselima mape, odnos prema cvoru; y = gde su stopala).
// Likovi stoje pored groba, ne preko broja. Prvo mesto je uvek za vas tim.
const SLOTS_AROUND: [number, number][] = [
  [19, 4],
  [-19, 4],
  [33, 2],
  [-33, 2],
  [26, 14],
  [-26, 14],
  [12, 17],
  [-12, 17],
  [0, 19],
  [40, 12],
  [-40, 12],
];
// Start: tabla START je ispod tacke, timovi stoje u dva reda iznad nje.
const SLOTS_START: [number, number][] = [
  [0, 1],
  [-14, 1],
  [14, 1],
  [-28, 1],
  [28, 1],
  [-7, -8],
  [7, -8],
  [-21, -8],
  [21, -8],
  [0, -16],
  [-35, -8],
];

type Props = {
  teams: PublicTeam[];
  myTeamId?: string;
  /** Koliko checkpointa je moj tim pronasao (osvetljeni cvorovi). */
  myProgress?: number;
};

const pct = (v: number, of: number) => `${(v / of) * 100}%`;

export function TreasureMap({ teams, myTeamId, myProgress = 0 }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (canvasRef.current) drawMap(canvasRef.current);
  }, []);

  // Tim stoji na cvoru = broj pronadjenih checkpointa (ne pravi checkpoint: rute su tajne).
  const placed = useMemo(() => {
    const byNode = new Map<number, PublicTeam[]>();
    for (const t of teams) {
      const list = byNode.get(t.progress) ?? [];
      list.push(t);
      byNode.set(t.progress, list);
    }
    const out: { team: PublicTeam; x: number; y: number; mine: boolean }[] = [];
    for (const [node, list] of byNode) {
      // moj tim napred; ostali po tome ko je prvi stigao (zavrsio) pa ko se prvi prijavio
      list.sort((a, b) => {
        if (a.id === myTeamId) return -1;
        if (b.id === myTeamId) return 1;
        return (a.finished_at ?? a.created_at ?? '').localeCompare(b.finished_at ?? b.created_at ?? '');
      });
      list.forEach((team, i) => {
        const slots = node === 0 ? SLOTS_START : SLOTS_AROUND;
        const [dx, dy] = slots[i % slots.length];
        const ring = Math.floor(i / slots.length);
        out.push({
          team,
          x: Math.min(MAP_W - 8, Math.max(8, NODES[node].x + dx + ring * 4)),
          y: NODES[node].y + dy - ring * 4,
          mine: team.id === myTeamId,
        });
      });
    }
    return out;
  }, [teams, myTeamId]);

  const selectedTeam = teams.find((t) => t.id === selected);

  return (
    <div className="tmap" onClick={() => setSelected(null)}>
      <canvas ref={canvasRef} className="tmap-canvas" aria-hidden="true" />

      <img className="tmap-soul tmap-soul--1" src={new URL('../assets/dusa-1.png', import.meta.url).href} alt="" />
      <img className="tmap-soul tmap-soul--2" src={new URL('../assets/dusa-2.png', import.meta.url).href} alt="" />

      {NODES.map((n, i) => {
        const reached = i > 0 && i <= myProgress;
        const next = myTeamId && i === myProgress + 1;
        return (
          <div
            key={i}
            className={`tmap-node ${i === 0 ? 'tmap-node--start' : ''} ${reached ? 'tmap-node--reached' : ''} ${next ? 'tmap-node--next' : ''}`}
            style={{ left: pct(n.x, MAP_W), top: pct(n.y, MAP_H) }}
          >
            {i === 0 ? (
              <span className="tmap-node-label">START</span>
            ) : i === NODES.length - 1 ? (
              <img className="tmap-chest" src={CHEST} alt={`Checkpoint ${i}: kovčeg`} draggable={false} />
            ) : (
              <span className="tmap-grave">
                <img src={GRAVES[i - 1].idle} alt={`Checkpoint ${i}`} draggable={false} />
                <img className="tmap-grave-lit" src={GRAVES[i - 1].lit} alt="" draggable={false} />
              </span>
            )}
          </div>
        );
      })}

      {placed.map(({ team, x, y, mine }) => (
        <button
          key={team.id}
          type="button"
          className={`tmap-team ${mine ? 'tmap-team--mine' : ''} ${team.finished_at ? 'tmap-team--done' : ''}`}
          style={{ left: pct(x, MAP_W), top: pct(y, MAP_H), zIndex: Math.round(y) + (mine ? 300 : 0) }}
          onClick={(e) => {
            e.stopPropagation();
            setSelected(selected === team.id ? null : team.id);
          }}
          aria-label={`${teamName(team.character_id)}: ${team.progress} od 5`}
        >
          <img src={spriteUrl(team.character_id)} alt="" draggable={false} />
          {mine && <span className="tmap-team-you">VI</span>}
        </button>
      ))}

      {selectedTeam && (
        <div
          className="tmap-tooltip"
          style={{
            left: pct(Math.min(Math.max(NODES[selectedTeam.progress].x, 40), MAP_W - 40), MAP_W),
            top: pct(NODES[selectedTeam.progress].y - 30, MAP_H),
          }}
        >
          <strong>{teamName(selectedTeam.character_id)}</strong>
          <span>{selectedTeam.finished_at ? 'PRONASLI BLAGO!' : `${selectedTeam.progress}/5 checkpointa`}</span>
        </div>
      )}
    </div>
  );
}
