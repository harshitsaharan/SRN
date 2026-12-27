import React from 'react';
import { Play, Shuffle, Sparkles } from 'lucide-react';
import type { PersonalMix, PersonalShelves as Shelves } from '../services/personalMixes';
import type { Track } from '../types/music';

interface PersonalShelvesProps {
  shelves: Shelves;
  because: { seed: Track; tracks: Track[] } | null;
  currentTrackId: string | null;
  mutedClass: string;
  onPlayList: (list: Track[], start?: Track) => void;
  onShuffleList: (list: Track[]) => void;
  /** Opens the mix as a playlist page so its songs can be seen before playing. */
  onOpenMix?: (mix: PersonalMix) => void;
}

/** A blend card: its songs' covers fanned out over a tint that is unique to that blend. */
const BlendCard: React.FC<{ mix: PersonalMix; mutedClass: string; onPlay: () => void; onOpen?: () => void }> = ({ mix, mutedClass, onPlay, onOpen }) => {
  const fan = mix.covers.slice(0, 3);
  const rotations = fan.length === 1 ? [0] : fan.length === 2 ? [-6, 6] : [-10, 0, 10];
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen ?? onPlay}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          (onOpen ?? onPlay)();
        }
      }}
      className="snap-start shrink-0 w-40 text-left group srn-card-interactive cursor-pointer"
      aria-label={onOpen ? `Open ${mix.title}` : `Play ${mix.title}`}
    >
      <div
        className="relative h-40 w-40 overflow-hidden rounded-2xl shadow-xl"
        style={{
          background: `linear-gradient(145deg, hsl(${mix.hue} 62% 46%), hsl(${(mix.hue + 50) % 360} 55% 22%))`,
        }}
      >
        <div className="absolute inset-x-0 top-3 flex justify-center">
          {fan.map((src, i) => (
            <img
              key={src}
              src={src}
              alt=""
              draggable={false}
              className="h-[84px] w-[84px] rounded-xl object-cover shadow-lg ring-1 ring-white/20"
              style={{ transform: `rotate(${rotations[i]}deg) translateY(${i === 1 ? -4 : 2}px)`, marginLeft: i === 0 ? 0 : -26, zIndex: i === 1 ? 2 : 1 }}
            />
          ))}
        </div>
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/55 to-transparent p-2.5 pt-8">
          <div className="text-[15px] font-black leading-tight text-white drop-shadow">{mix.title}</div>
        </div>
        <button
          type="button"
          aria-label={`Play ${mix.title}`}
          onClick={(e) => {
            e.stopPropagation();
            onPlay();
          }}
          className="absolute bottom-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 backdrop-blur-sm active:scale-90"
        >
          <Play className="ml-0.5 h-3.5 w-3.5 fill-white text-white" />
        </button>
      </div>
      <div className={`mt-2 truncate text-[11px] ${mutedClass}`}>{`${mix.tracks.length} songs`}{mix.subtitle ? ` · ${mix.subtitle}` : ''}</div>
    </div>
  );
};

export const SongCard: React.FC<{ track: Track; active: boolean; mutedClass: string; onPlay: () => void }> = ({ track, active, mutedClass, onPlay }) => (
  <button onClick={onPlay} className="snap-start shrink-0 w-36 text-left group srn-card-interactive">
    <div className={`relative h-36 w-36 overflow-hidden rounded-2xl shadow-xl ${active ? 'ring-2 ring-[var(--ink-primary)]' : ''}`}>
      <img src={track.coverUrl} alt={track.title} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
      <div className="absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 backdrop-blur-sm">
        <Play className="ml-0.5 h-3 w-3 fill-white text-white" />
      </div>
    </div>
    <div className={`mt-2 truncate text-[13px] font-bold ${active ? 'text-[var(--ink-primary)]' : ''}`}>{track.title}</div>
    <div className={`truncate text-[11px] ${mutedClass}`}>{track.artist}</div>
  </button>
);

export const PersonalShelves: React.FC<PersonalShelvesProps> = ({
  shelves,
  because,
  currentTrackId,
  mutedClass,
  onPlayList,
  onShuffleList,
  onOpenMix,
}) => {
  const blends = shelves.blends;
  const hasAnything = blends.length > 0 || shelves.mixtapes.length > 0 || shelves.dusty.length > 0 || (because && because.tracks.length > 0);
  if (!hasAnything) return null;

  return (
    <>
      {shelves.mixtapes.length > 0 && (
        <section className="space-y-3" aria-label="Mixtapes for you">
          <div>
            <h2 className="flex items-center gap-1.5 text-lg sm:text-xl font-extrabold tracking-tight">
              <Sparkles className="h-4 w-4 text-[var(--ink-primary)]" />
              Mixtapes for you
            </h2>
            <p className={`text-[11px] ${mutedClass}`}>One for each artist you love, with similar songs mixed in</p>
          </div>
          <div className="flex snap-x gap-3.5 overflow-x-auto pb-2">
            {shelves.mixtapes.map((mix) => (
              <BlendCard key={mix.id} mix={mix} mutedClass={mutedClass} onPlay={() => onPlayList(mix.tracks, mix.tracks[0])} onOpen={onOpenMix ? () => onOpenMix(mix) : undefined} />
            ))}
          </div>
        </section>
      )}

      {blends.length > 0 && (
        <section className="space-y-3" aria-label="Blends made from your listening">
          <div>
            <h2 className="flex items-center gap-1.5 text-lg sm:text-xl font-extrabold tracking-tight">
              <Sparkles className="h-4 w-4 text-[var(--ink-primary)]" />
              Blends for you
            </h2>
            <p className={`text-[11px] ${mutedClass}`}>Built from what you actually play, never the same artist twice in a row</p>
          </div>
          <div className="flex snap-x gap-3.5 overflow-x-auto pb-2">
            {blends.map((mix) => (
              <BlendCard key={mix.id} mix={mix} mutedClass={mutedClass} onPlay={() => onPlayList(mix.tracks, mix.tracks[0])} onOpen={onOpenMix ? () => onOpenMix(mix) : undefined} />
            ))}
          </div>
        </section>
      )}

      {because && because.tracks.length > 0 && (
        <section className="space-y-3" aria-label="Because you played">
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <div className={`text-[11px] font-bold uppercase tracking-wider ${mutedClass}`}>Because you played</div>
              <h2 className="truncate text-lg sm:text-xl font-extrabold tracking-tight">{because.seed.title}</h2>
            </div>
            <button
              onClick={() => onShuffleList(because.tracks)}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-bold hover:bg-white/15"
            >
              <Shuffle className="h-3 w-3" />
              Play
            </button>
          </div>
          <div className="flex snap-x gap-3.5 overflow-x-auto pb-2">
            {because.tracks.map((track) => (
              <SongCard
                key={`because-${track.id}`}
                track={track}
                active={track.id === currentTrackId}
                mutedClass={mutedClass}
                onPlay={() => onPlayList(because.tracks, track)}
              />
            ))}
          </div>
        </section>
      )}

      {shelves.dusty.length > 0 && (
        <section className="space-y-3" aria-label="Forgotten favorites">
          <div className="flex items-end justify-between gap-3">
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">Forgotten favorites</h2>
              <p className={`text-[11px] ${mutedClass}`}>Songs you loved but have not played for a while</p>
            </div>
            <button
              onClick={() => onShuffleList(shelves.dusty)}
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-bold hover:bg-white/15"
            >
              <Shuffle className="h-3 w-3" />
              Shuffle
            </button>
          </div>
          <div className="flex snap-x gap-3.5 overflow-x-auto pb-2">
            {shelves.dusty.slice(0, 12).map((track) => (
              <SongCard
                key={`dusty-${track.id}`}
                track={track}
                active={track.id === currentTrackId}
                mutedClass={mutedClass}
                onPlay={() => onPlayList(shelves.dusty, track)}
              />
            ))}
          </div>
        </section>
      )}
    </>
  );
};

/** A titled horizontal row of song cards (used for Downloaded and New from your artists). */
export const SongShelf: React.FC<{
  title: string;
  subtitle: string;
  tracks: Track[];
  currentTrackId: string | null;
  mutedClass: string;
  actionLabel?: string;
  onPlayList: (list: Track[], start?: Track) => void;
  onShuffleList?: (list: Track[]) => void;
}> = ({ title, subtitle, tracks, currentTrackId, mutedClass, actionLabel = 'Shuffle', onPlayList, onShuffleList }) => {
  if (tracks.length === 0) return null;
  return (
    <section className="space-y-3" aria-label={title}>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">{title}</h2>
          <p className={`text-[11px] ${mutedClass}`}>{subtitle}</p>
        </div>
        {onShuffleList && (
          <button
            onClick={() => onShuffleList(tracks)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-bold hover:bg-white/15"
          >
            <Shuffle className="h-3 w-3" />
            {actionLabel}
          </button>
        )}
      </div>
      <div className="flex snap-x gap-3.5 overflow-x-auto pb-2">
        {tracks.slice(0, 14).map((track) => (
          <SongCard
            key={`${title}-${track.id}`}
            track={track}
            active={track.id === currentTrackId}
            mutedClass={mutedClass}
            onPlay={() => onPlayList(tracks, track)}
          />
        ))}
      </div>
    </section>
  );
};
