import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CHARACTERS, characterById } from "@/characters/characters";
import { Sprite } from "@/characters/Sprite";
import {
  PixelButton,
  PixelPanel,
  SlimeTitle,
  Spinner,
} from "@/components/Pixel";
import { login, signup } from "@/lib/api";
import { ApiError, toApiError } from "@/lib/errors";
import type { AuthResult, Game, PublicTeam } from "@/lib/types";
import { sfx } from "@/lib/sound";
import { CharacterSelect } from "./CharacterSelect";
import groblje from "@/assets/groblje.png";
import "./Onboarding.scss";

type Stage = "landing" | "login" | "select" | "reveal";

type Props = {
  teams: PublicTeam[] | null;
  game: Game | null;
  onAuthenticated: (auth: AuthResult) => void;
};

export function Onboarding({ teams, game, onAuthenticated }: Props) {
  const [stage, setStage] = useState<Stage>("landing");
  const [created, setCreated] = useState<AuthResult | null>(null);

  const taken = new Set((teams ?? []).map((t) => t.character_id));
  const allTaken = taken.size >= CHARACTERS.length;
  const closed = game?.status === "finished";

  if (stage === "login") {
    return (
      <CodeLogin
        onBack={() => setStage("landing")}
        onSuccess={onAuthenticated}
      />
    );
  }

  if (stage === "select") {
    return (
      <CharacterSelect
        taken={taken}
        onBack={() => setStage("landing")}
        onConfirm={async (characterId) => {
          const auth = await signup(characterId);
          setCreated(auth);
          setStage("reveal");
        }}
      />
    );
  }

  if (stage === "reveal" && created) {
    return (
      <CodeReveal auth={created} onContinue={() => onAuthenticated(created)} />
    );
  }

  return (
    <main className="ob ob-landing">
      <div className="ob-landing-top">
        <span className="ob-badge">HZS 2026</span>
        <SlimeTitle className="ob-landing-title">
          Treasure
          <br />
          Hunt
        </SlimeTitle>
      </div>

      <div className="ob-landing-play">
        <div className="ob-parade" aria-hidden="true">
          <div className="ob-parade-track">
            {[...CHARACTERS, ...CHARACTERS].map((c, i) => (
              <Sprite
                key={i}
                characterId={c.id}
                className={`ob-parade-sprite ${taken.has(c.id) ? "is-taken" : ""}`}
              />
            ))}
          </div>
        </div>

        <div className="ob-landing-actions">
          <PixelButton
            size="lg"
            onClick={() => {
              sfx.move();
              setStage("select");
            }}
            disabled={closed || allTaken}
          >
            Novi tim
          </PixelButton>
          <PixelButton
            variant="ghost"
            onClick={() => {
              sfx.move();
              setStage("login");
            }}
          >
            Imam kod tima
          </PixelButton>
          <p className="ob-landing-status">
            {teams === null ? (
              <Spinner label="Povezivanje..." />
            ) : closed ? (
              "Igra je završena."
            ) : allTaken ? (
              "Svi likovi su zauzeti. Uđite kodom svog tima."
            ) : (
              <>
                {game?.status === "running"
                  ? "Igra je u toku"
                  : "Igra još nije počela"}{" "}
                · prijavljenih timova: {teams.length}/{CHARACTERS.length}
              </>
            )}
          </p>
        </div>
      </div>

      <div className="ob-graveyard">
        <img src={groblje} alt="" />
        <SecretCross />
      </div>
    </main>
  );
}

// ---------------------------------------------------------------------------

/** Skriveni ulaz u admin: 5 brzih klikova na krst u groblju (lozinka se i dalje trazi). */
function SecretCross() {
  const navigate = useNavigate();
  const taps = useRef({ count: 0, last: 0 });

  return (
    <button
      type="button"
      className="ob-secret"
      tabIndex={-1}
      aria-hidden="true"
      onClick={(e) => {
        const t = taps.current;
        t.count = e.timeStamp - t.last < 700 ? t.count + 1 : 1;
        t.last = e.timeStamp;
        if (t.count === 5) void navigate("/admin");
      }}
    />
  );
}

// ---------------------------------------------------------------------------

function CodeLogin({
  onBack,
  onSuccess,
}: {
  onBack: () => void;
  onSuccess: (auth: AuthResult) => void;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const submit = async (value: string) => {
    setBusy(true);
    setError(null);
    try {
      const auth = await login(value);
      sfx.success();
      onSuccess(auth);
    } catch (e) {
      sfx.error();
      setError((e instanceof ApiError ? e : toApiError(e)).message);
      setCode("");
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  const press = (d: string) => {
    if (busy) return;
    sfx.move();
    setError(null);
    const next = (code + d).slice(0, 4);
    setCode(next);
    if (next.length === 4) void submit(next);
  };

  return (
    <main className="ob ob-form">
      <SlimeTitle as="h2" className="ob-form-title">
        Kod tima
      </SlimeTitle>
      <p className="ob-form-text">
        Unesite 4 cifre koje je vaš tim dobio pri prijavi.
      </p>

      <label className={`ob-code ${error ? "is-error" : ""}`}>
        {[0, 1, 2, 3].map((i) => (
          <span
            key={i}
            className={`ob-code-box ${i === code.length && !busy ? "is-active" : ""}`}
          >
            {code[i] ?? ""}
          </span>
        ))}
        <input
          ref={inputRef}
          className="ob-code-input"
          value={code}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={4}
          disabled={busy}
          aria-label="Kod tima"
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, "").slice(0, 4);
            setCode(v);
            setError(null);
            if (v.length === 4) void submit(v);
          }}
        />
      </label>

      <p className="ob-error ob-code-msg">
        {busy ? <Spinner label="Proveravam..." /> : (error ?? " ")}
      </p>

      <div className="ob-keypad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <button
            key={d}
            type="button"
            className="ob-key"
            onClick={() => press(d)}
          >
            {d}
          </button>
        ))}
        <button type="button" className="ob-key ob-key--muted" onClick={onBack}>
          ←
        </button>
        <button type="button" className="ob-key" onClick={() => press("0")}>
          0
        </button>
        <button
          type="button"
          className="ob-key ob-key--muted"
          onClick={() => {
            sfx.move();
            setCode(code.slice(0, -1));
          }}
          aria-label="Obriši"
        >
          ⌫
        </button>
      </div>
    </main>
  );
}

// ---------------------------------------------------------------------------

function CodeReveal({
  auth,
  onContinue,
}: {
  auth: AuthResult;
  onContinue: () => void;
}) {
  const character = characterById(auth.team.character_id);
  useEffect(() => {
    sfx.fanfare();
  }, []);

  return (
    <main
      className="ob ob-reveal"
      style={{ "--accent": character.accent } as React.CSSProperties}
    >
      <div className="ob-reveal-hero">
        <div className="ob-reveal-glow" />
        <Sprite characterId={character.id} className="ob-reveal-sprite" />
      </div>
      <p className="ob-reveal-char">Vaš tim se zove</p>
      <SlimeTitle as="h2" className="ob-reveal-team">
        {character.name}
      </SlimeTitle>

      <PixelPanel tone="green" className="ob-reveal-code">
        <span className="ob-reveal-code-label">Pristupni kod tima</span>
        <span className="ob-reveal-digits">
          {auth.code.split("").map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </span>
        <span className="ob-reveal-code-help">
          Zapišite ga! Sa ovim kodom ostali članovi tima ulaze sa svojih
          telefona i nastavljate gde ste stali.
        </span>
      </PixelPanel>

      <PixelButton size="lg" onClick={onContinue}>
        Uđi u igru
      </PixelButton>
    </main>
  );
}
