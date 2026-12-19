// WorldCoreWeather: daylight, sky and field-weather methods, mixed into World by sim.js.
import { DAY, REGIONS, SKIES } from './util.js';
import { FIELD_WEATHER, fieldBoost, skyWeatherKind, weatherKind, weatherType } from '../fieldWeather.js';
import { regionSkyPool } from '../climates.js';

/** @param {new (...args: any[]) => any} Base */
export function WorldCoreWeather(Base) {
  return class extends Base {
    daylight() {
      return 0.5 - 0.5 * Math.cos((this.time / DAY) * Math.PI * 2 + Math.PI * 0.6);
    }
    isNight() {
      return this.daylight() < 0.3;
    }
    stepSky(dt) {
      this.sky.forEach((s, i) => {
        if (Object.hasOwn(s, 'ev')) return;
        if ((s.t -= dt) > 0) return;
        // BR-CLIMATE: sky weights follow the region's climate histogram (one biome sky per mix entry) with one RNG draw.
        const k = this.pick(regionSkyPool(REGIONS[i].mix, SKIES));
        if (k !== s.k && k !== 'clear')
          this.fx.push({
            k: 'feed',
            s: `${REGIONS[i].n}: ${{ rain: 'It started to rain', sun: 'The sunlight turned harsh', sand: 'A sandstorm kicked up', snow: 'It started to snow', fog: 'A thick fog rolled in' }[k]}!`,
            sky: 1,
          });
        s.k = k;
        s.t = 70 + this.rand() * 80;
      });
    }
    skyAt(x, y) {
      return this.sky[this.regionOf(x, y)].k;
    }
    // BR-6: field weather state. One shared field overrides the regional sky while active; no RNG is drawn.
    fieldKind() {
      const f = this.field;
      return f && f.t > 0 && Object.hasOwn(FIELD_WEATHER.kinds, f.k) ? f.k : null;
    }
    setWeather(v, time = FIELD_WEATHER.time, by = null) {
      const k = weatherKind(v);
      if (!k) return null;
      const f = { k, t: Number.isFinite(time) && time > 0 ? time : FIELD_WEATHER.time, by: by?.id ?? null };
      this.field = f;
      return f;
    }
    clearWeather() {
      this.field = null;
    }
    stepField(dt) {
      const f = this.field;
      if (!f) return;
      if (Number.isFinite(f.t) && (f.t -= dt) <= 0) this.field = null;
    }
    // Effective weather kind at a world position: active field weather wins over the region sky.
    weatherAt(x, y) {
      const k = this.fieldKind();
      if (k) return k;
      return skyWeatherKind(this.skyAt(x ?? 0, y ?? 0));
    }
    weatherTypeAt(p) {
      const k = this.weatherAt(p?.x ?? 0, p?.y ?? 0);
      return k ? weatherType(k) : null;
    }
    fieldMul(type) {
      return fieldBoost(this.fieldKind(), type);
    }
    // Terrain weather only affects grounded entities: Flying types and levitators float above it.
    grounded(p) {
      if (!p) return false;
      const types = Array.isArray(p.types) ? p.types : [];
      return !types.includes('flying') && !p.A?.hover;
    }
    flush() {
      this.fx = [];
      this.added = [];
      this.removed = [];
    }
  };
}
