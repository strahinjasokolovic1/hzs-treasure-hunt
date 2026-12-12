import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { spriteUrl } from '@/characters/spriteUrl';
import { teamName } from '@/characters/characters';
import type { PublicTeam } from '@/lib/types';
import { drawMap, MAP_H, MAP_W, NODES, pathSamples } from './mapArt';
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

// Raspored likova (u pikselima mape; y = gde su stopala). Lik je sirok oko 20 px mape,
// a susedni se preklapaju za ~15%, pa na checkpointu nastaje guzva.
const STEP = 17;
const CROWD_STEP = 14; // u guzvi su likovi gusce
const CROWD_ROW = 3; // najvise likova u jednom redu guzve
const MARGIN = 11;

/** Start: svi timovi u jednom vodoravnom redu iznad table START, centrirano. */
function startSlots(count: number): [number, number][] {
  const step = count > 1 ? Math.min(STEP, (MAP_W - 2 * MARGIN) / (count - 1)) : 0;
  const x0 = NODES[0].x - (step * (count - 1)) / 2;
  return Array.from({ length: count }, (_, i) => [x0 + i * step, NODES[0].y + 1]);
}

/** Checkpoint: guzva pored groba, prema sredini mape. Prvi red stoji uz grob i puni se prvi
 *  (prvi koji su stigli su najblize grobu), drugi red je malo iza i pomeren za pola koraka,
 *  treci je ispred. */
function crowdSlots(node: number, count: number): [number, number][] {
  const n = NODES[node];
  const dir = node < NODES.length - 1 && n.x > MAP_W / 2 ? -1 : 1;
  const first = n.x + dir * (node === NODES.length - 1 ? 32 : 28); // prvi lik, pored groba/kovcega
  const room = dir > 0 ? MAP_W - MARGIN - first : first - MARGIN;
  const rows = [
    { dy: 3, shift: 0 },
    { dy: -8, shift: CROWD_STEP / 2 },
    { dy: 13, shift: CROWD_STEP / 2 },
    { dy: -19, shift: 0 },
  ];
  const out: [number, number][] = [];
  for (let r = 0; out.length < count; r++) {
    const row = rows[r % rows.length];
    const fit = Math.floor((room - row.shift) / CROWD_STEP) + 1;
    const cap = Math.max(1, Math.min(CROWD_ROW, fit));
    for (let k = 0; k < cap && out.length < count; k++) {
      const x = first + dir * (row.shift + k * CROWD_STEP + Math.floor(r / rows.length) * 3 * CROWD_STEP);
      out.push([Math.min(MAP_W - MARGIN, Math.max(MARGIN, x)), n.y + row.dy]);
    }
  }
  return out;
}

// Mehurici koji ključaju na putu od sluzi: rastu, pa puknu, svaki svojim ritmom.
// Nema ih kod samih checkpointa (tamo su grobovi i likovi).
const BUBBLES = (() => {
  const rand = (i: number, k: number) => {
    const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const free = pathSamples(1).filter((p) => NODES.every((n) => Math.hypot(n.x - p.x, n.y - p.y) > 16));
  const count = 22;
  return Array.from({ length: count }, (_, i) => {
    const p = free[Math.floor(((i + rand(i, 1) * 0.8) / count) * free.length)];
    const off = (rand(i, 2) - 0.5) * 3; // malo levo/desno od sredine puta
    return {
      x: p.x - p.ty * off,
      y: p.y + p.tx * off - 0.5,
      size: rand(i, 3) > 0.7 ? 7 : rand(i, 3) > 0.35 ? 6 : 5,
      duration: 1.6 + rand(i, 4) * 2.2,
      delay: -rand(i, 5) * 4,
    };
  });
})();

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
      // vas tim prvi; ostali po tome ko je prvi stigao na ovaj checkpoint
      const arrived = (t: PublicTeam) => t.finished_at ?? t.updated_at ?? t.created_at ?? '';
      list.sort((a, b) => {
        if (a.id === myTeamId) return -1;
        if (b.id === myTeamId) return 1;
        return arrived(a).localeCompare(arrived(b));
      });
      const slots = node === 0 ? startSlots(list.length) : crowdSlots(node, list.length);
      list.forEach((team, i) => {
        const [x, y] = slots[i];
        out.push({ team, x, y, mine: team.id === myTeamId });
      });
    }
    return out;
  }, [teams, myTeamId]);

  const selectedTeam = teams.find((t) => t.id === selected);

  return (
    <div className="tmap" onClick={() => setSelected(null)}>
      <canvas ref={canvasRef} className="tmap-canvas" aria-hidden="true" />

      <div className="tmap-bubbles" aria-hidden="true">
        {BUBBLES.map((b, i) => (
          <span
            key={i}
            className="tmap-bubble"
            style={
              {
                left: pct(b.x, MAP_W),
                top: pct(b.y, MAP_H),
                width: `${(b.size / MAP_W) * 100}cqw`,
                '--bubble-duration': `${b.duration}s`,
                '--bubble-delay': `${b.delay}s`,
              } as CSSProperties
            }
          />
        ))}
      </div>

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
          style={{ left: pct(x, MAP_W), top: pct(y, MAP_H), zIndex: Math.round(y) * 2 + (mine ? 1000 : 0) }}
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
            left: pct(Math.min(Math.max(NODES[selectedTeam.progress].x, 48), MAP_W - 48), MAP_W),
            top: pct(NODES[selectedTeam.progress].y - 34, MAP_H),
          }}
        >
          <strong>{teamName(selectedTeam.character_id)}</strong>
          <span>{selectedTeam.finished_at ? 'PRONASLI BLAGO!' : `${selectedTeam.progress}/5 checkpointa`}</span>
        </div>
      )}
    </div>
  );
}
