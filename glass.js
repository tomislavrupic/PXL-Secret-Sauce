// Transparent instrument overlay. All positions are in the original plate's pixels.
(() => {
  'use strict';
  const W = 1086, H = 1448;
  const clamp = x => Math.max(0, Math.min(1, x));
  const sq = x => x * x;
  const { sin, abs, floor, exp } = Math;

  // Circuit, distance along circuit, inner radius, start and cubic segments.
  // Paint the rear pipes first and stop each segment at the steel fittings.
  const pipes = [
    [0, 0, 13, 599, 98, 626, 78, 668, 82, 686, 119],
    [1, 0, 12, 215, 789, 109, 849, 82, 934, 154, 959],
    [1, 220, 10, 170, 881, 170, 903, 170, 928, 170, 965],
    [1, 334, 14, 173, 1021, 174, 1087, 192, 1148, 266, 1144, 300, 1144, 339, 1142, 357, 1137],
    [2, 0, 14, 133, 557, 106, 576, 77, 598, 69, 611],
    [2, 97, 14, 52, 649, 49, 664, 50, 680, 50, 696],
    [2, 190, 14, 51, 748, 57, 805, 104, 822, 153, 813],
    [3, 0, 10, 248, 501, 292, 506, 320, 504, 335, 510],
    [3, 94, 14, 339, 516, 380, 518, 240, 575, 238, 669, 236, 699, 249, 722, 269, 735],
    [4, 0, 14, 137, 675, 131, 719, 206, 770, 295, 816, 330, 835, 369, 855, 401, 870],
    [5, 0, 13, 898, 434, 840, 489, 888, 591, 922, 632, 942, 655, 950, 664, 957, 683],
    [5, 342, 11, 969, 717, 974, 731, 978, 740, 980, 746],
    [5, 424, 11, 992, 796, 1006, 842, 984, 870, 953, 872],
    [5, 534, 13, 913, 877, 886, 876, 879, 859, 878, 832],
    [6, 0, 14, 970, 633, 1035, 632, 1065, 702, 1014, 757, 986, 788, 943, 797, 904, 794],
    [6, 279, 14, 877, 791, 890, 678, 822, 635, 783, 595, 744, 556, 726, 484, 738, 444]
  ];

  // Map every glass pixel to a distance along the pipe and a signed radius.
  // Keep the expensive curve evaluation, projection and rim optics out of draw().
  function project(path, tile) {
    const [route, offset, radius, startX, startY] = path;
    const pad = radius * 1.5;
    const xs = path.filter((_, i) => i >= 3 && i % 2);
    const ys = path.filter((_, i) => i >= 4 && !(i % 2));
    const x0 = floor(Math.min(...xs) - pad), y0 = floor(Math.min(...ys) - pad);
    const w = Math.ceil(Math.max(...xs) + pad) - x0;
    const h = Math.ceil(Math.max(...ys) + pad) - y0;
    const nearest = new Float32Array(w * h).fill(pad * pad);
    const position = new Float32Array(w * h), radial = new Float32Array(w * h);
    let x = startX, y = startY, length = 0;
    for (let b = 5; b < path.length; b += 6) {
      const ax = x, ay = y, [bx, by, cx, cy, dx, dy] = path.slice(b, b + 6);
      const samples = Math.ceil((Math.hypot(ax-bx, ay-by) + Math.hypot(bx-cx, by-cy)
                              + Math.hypot(cx-dx, cy-dy)) / 2.8);
      for (let k = 1; k <= samples; ++k) {
        const t = k / samples, m = 1 - t;
        const px = m*m*m*ax + 3*m*m*t*bx + 3*m*t*t*cx + t*t*t*dx;
        const py = m*m*m*ay + 3*m*m*t*by + 3*m*t*t*cy + t*t*t*dy;
        const ux = px-x, uy = py-y, d = Math.hypot(ux, uy);
        if (d < .001) continue;
        const endX = Math.ceil(Math.max(x, px) + pad), endY = Math.ceil(Math.max(y, py) + pad);
        for (let iy = floor(Math.min(y, py) - pad); iy < endY; ++iy) {
          for (let ix = floor(Math.min(x, px) - pad); ix < endX; ++ix) {
            const vx = ix+.5-x, vy = iy+.5-y;
            const f = (ux*vx + uy*vy) / (d*d), q = clamp(f);
            const dist = sq(vx-q*ux) + sq(vy-q*uy);
            const index = (iy-y0)*w + ix-x0;
            if (dist >= nearest[index]) continue;
            nearest[index] = dist;
            position[index] = length + f*d;
            radial[index] = (ux*vy - uy*vx) / (d*radius);
          }
        }
        length += d;
        x = px; y = py;
      }
    }

    const table = [];
    for (let i = 0; i < nearest.length; ++i) {
      const s = position[i];
      if (s <= 0 || s >= length || nearest[i] >= pad*pad) continue;
      const u = radial[i], r = abs(u);
      const end = clamp(Math.min(s, length-s) / 5);
      const coat = end * clamp((1-r)*10);
      const glint = .33*exp(-sq((u+.6)*9)) + .2*exp(-sq((r-.89)*17));
      const glow = end * sq(1-r/1.5);
      const pixel = (y0 + floor(i/w) - tile.y) * tile.image.width + x0 + i%w - tile.x;
      table.push(4*pixel, 11*Math.round(s), u, coat, glint, glow);
    }
    return { route, offset, radius, data: tile.image.data, map: new Float32Array(table),
             rings: new Float32Array(11 * (1 + Math.ceil(length))) };
  }

  // HSV with value 1. Use a float palette so the core, halo and specular
  // reflections can be mixed before clamping to the display gamut.
  function colour(turn, saturation, result, i) {
    const h = 6 * (turn - floor(turn));
    result[i]   = 1 - saturation * clamp(2 - abs(h-3));
    result[i+1] = 1 - saturation * clamp(abs(h-2) - 1);
    result[i+2] = 1 - saturation * clamp(abs(h-4) - 1);
  }

  function paintPipe(pipe, travel, pressure, hit, high, flow, air, viscosity, type, prism, hue) {
    const { route, offset, radius, data, map, rings } = pipe;
    const phase = (route % 2 ? -travel : travel) + 57.23*route;
    const spacing = 34 * (1 + viscosity);
    const amount = clamp(flow*1.9);
    const light = .82 + .28*pressure + .27*hit;
    const halo = .12 + .15*pressure + .23*hit;

    // Generate the moving longitudinal texture only once per cross-section.
    for (let k = 0; k < rings.length; k += 11) {
      const s = k/11 + offset - phase;
      const a = sin(s*.031 + sin(s*.017)*1.3);
      const b = sin(s*.085 + .55*sin(s*.12));
      const c = sin(s*.176 + 3*a);
      const wave = .5*a + .31*b + .19*c;
      const heat = clamp((wave + .15)*1.4);
      const turn = prism ? hue + .41*sin(s*.012+.33*a) + .11*route + .13*high + .16*hit : hue;
      colour(turn, type === 1 ? (prism ? .59 : .29) : .93, rings, k);
      let fill, intensity, seam;
      switch (type) {
        case 1: // Mercury: broken, mirror-bright surfaces.
          fill = clamp(.66+wave*1.25); intensity = .78+.37*c; seam = .53+.39*b;
          break;
        case 2: // Lava: hot dense folds with darker shoulders.
          fill = clamp(.96+.65*a); intensity = .62+.58*heat; seam = .39*a+.35*b;
          break;
        case 3: // Slime: thick bright gel.
          fill = .9+.1*b; intensity = .58+.49*heat; seam = .35*b+.19*c;
          break;
        default: // Plasma: two filaments around a luminous core.
          fill = .74+.22*wave; intensity = .71+.43*heat; seam = .26*a+.21*b+.09*c;
      }
      rings[k+3] = amount * clamp(fill*1.22 + .8*(flow-.53) + .23*pressure);
      rings[k+4] = intensity;
      rings[k+5] = seam;
      rings[k+6] = wave;
      rings[k+7] = heat*heat;
      rings[k+8] = .07*high*sq(clamp((c-.67)*3));

      // Elliptical pockets with per-cell variation in size and position.
      const pos = s/spacing, cell = floor(pos+.5);
      const seed = .5+.5*sin(cell*49.17+8.07);
      let r = clamp(air*1.35-.26*seed)*(.45+.35*seed) + clamp(9*air)*.14;
      r *= .59+.46*seed;
      const x = (pos-cell-.16*sin(cell*1.737+1.53)*(1-r))*spacing / (radius*(1+viscosity*.56));
      // Keep offset and inverse radius together in the extra pocket table.
      rings[k+9] = r > .001 && abs(x) < r*1.27 ? 1/r : 0;
      rings[k+10] = x;
      pipe.across[k/11] = (.48-.36*r)*sin(12.13*cell)+.09*b;
    }
    const across = pipe.across;
    for (let p = 0; p < map.length; p += 6) {
      const pixel = map[p], k = map[p+1], u = map[p+2];
      const thread = 1 / (1 + sq((u-rings[k+5])*11));
      const core = rings[k+6], heat = rings[k+7];
      let bright = rings[k+4] * (1-.55*u*u) * light;
      let white = map[p+4] + rings[k+8];
      switch (type) {
        case 1:
          bright *= .43 + sq(clamp(.25+u+core))*.79;
          white += .83*thread + .42*clamp(1-abs(u+.44-.1*core)*5);
          break;
        case 2:
          bright *= .9 + .38*thread;
          white += heat*(.14+.26*thread);
          break;
        case 3:
          bright += .26*thread;
          white += .23*thread + .18*heat;
          break;
        default:
          white += thread*(.49+.14*hit) + clamp(1-abs(u+core)*14)*.21;
      }
      const invR = rings[k+9];
      let bubble = 0;
      if (invR) {
        const x = rings[k+10]*invR, y = (u-across[k/11])*invR, d = x*x + y*y;
        if (d < 1.6) {
          bubble = clamp((1.1-d)*4);
          bright *= 1-.94*bubble;
          white = white*(1-bubble) + clamp(1-abs(d-.85)*3)*(.25+.45*high)
                + clamp(1-7*(sq(x+.33)+sq(y+.4)))*.95;
        }
      }
      // Straight-alpha output leaves the actual machine visible through
      // the pigment. Keep the edges of the original glass and the fittings.
      const fill = rings[k+3], mix = map[p+3]*fill;
      const glow = map[p+5]*fill*halo*rings[k+4];
      const tint = Math.max(0, bright*mix+glow);
      const shine = white*mix;
      const alpha = Math.min(.95, mix*(.79-.19*bubble) + glow + .47*shine);
      const scale = alpha > .001 ? 255/alpha : 0;
      data[pixel]   = (rings[k]   * tint + shine) * scale;
      data[pixel+1] = (rings[k+1] * tint + shine) * scale;
      data[pixel+2] = (rings[k+2] * tint + shine) * scale;
      data[pixel+3] = alpha*255;
    }
  }

  function meters(g, f, accent) {
    const green = '#beff41', orange = '#ff5722';
    const { left, right, bass, mid, high, hit, wave } = f;
    function glow(x,y,r,level,tone) {
      if (!(level > .001)) return;
      const bloom = g.createRadialGradient(x,y,0,x,y,r);
      bloom.addColorStop(0, tone);
      bloom.addColorStop(.38, tone+'81');
      bloom.addColorStop(1, tone+'00');
      g.globalAlpha = clamp(level);
      g.fillStyle = bloom;
      g.fillRect(x-r,y-r,r*2,r*2);
    }
    function ladder(x,y,w,h,level,tone) {
      g.globalAlpha = .83;
      g.fillStyle = '#08121b';
      g.fillRect(x-2,y-2,w+4,h+4);
      g.fillStyle = tone;
      for (let i = 0; i < 16; ++i) {
        g.globalAlpha = i < 16*level ? .95 : .12;
        g.fillRect(x, y+(15-i)*h/16, w, h/16-.95);
      }
      glow(x+w*.5,y+h*(1-.62*level),w*2.7,.53*level,tone);
    }
    g.save();
    ladder(92,135,14,41,left,green);
    ladder(158,397,12,78,right,green);
    ladder(893,169,8,79,bass,orange);
    ladder(907,178,11,111,mid,green);
    ladder(927,302,5,27,high,orange);
    glow(555,179,46,hit*.78,accent);
    glow(930,359,51,hit*.81,orange);
    glow(654,534,56,high*.66,accent);
    glow(369,1206,27,bass*.77,green);
    glow(735,803,31,hit*.58,green);
    glow(705,880,29,high*.6,orange);
    glow(354,631,29,mid*.67,orange);
    glow(480,827,31,hit*.81,orange);
    glow(901,205,64,hit*.44,orange);
    g.fillStyle = accent;
    for (let i = 0; i < 3; ++i) {
      const level = i === 0 ? bass : i === 1 ? mid : high;
      for (let k = 0; k < 8; ++k) {
        g.globalAlpha = k < 8*level ? .83 : .11;
        g.fillRect(554+i*35,430-k*3,30,2);
      }
    }
    g.beginPath();
    g.rect(405,567,279,163);
    g.clip();
    glow(545,649,151,.055+.09*hit,accent);
    g.fillStyle = accent;
    g.globalAlpha = .125;
    for (let x = 412; x < 685; x += 24) g.fillRect(x,578,1,144);
    for (let y = 578; y <= 722; y += 24) g.fillRect(410,y,267,1);
    g.beginPath();
    for (let i = 0; i < 128; ++i) {
      const x = 407 + 2.17*i, y = 650 - 67*Math.max(-1,Math.min(1,wave?.[i] || 0));
      if (i) g.lineTo(x,y); else g.moveTo(x,y);
    }
    g.lineJoin = g.lineCap = 'round';
    g.strokeStyle = accent;
    for (const w of [17,8,3,1]) {
      g.lineWidth = w;
      g.globalAlpha = w === 17 ? .09 : w === 8 ? .22 : w === 3 ? .98 : .5;
      if (w === 1) g.strokeStyle = '#ffffff';
      g.stroke();
    }
    g.restore();
  }

  window.createGlass = canvas => {
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d', { alpha: true });
    const tile = (x,y,w,h) => ({x, y, image: g.createImageData(w,h)});
    const top = tile(570,55,147,90), left = tile(20,470,410,700), right = tile(690,400,390,510);
    const sections = pipes.map(p => {
      const run = project(p, p[0] === 0 ? top : p[0] < 5 ? left : right);
      run.across = new Float32Array(run.rings.length / 11);
      return run;
    });
    const travel = new Float64Array(7), pressure = new Float64Array(7);
    const rgb = new Float32Array(3);
    let lastIdle = '';
    return function draw(state, dtSeconds) {
      const { bass, mid, high, hit, fluid, prism } = state;
      const hue = state.hue/360, flow = clamp(state.flow*.01);
      const air = clamp(state.air*.01), viscosity = clamp(state.viscosity*.01);
      const quiet = Math.max(state.left,state.right,bass,mid,high,hit) < .00015;
      const dt = Math.min(.15, Math.max(0,dtSeconds || 0)) * 30;
      let resting = quiet;
      for (let i = 0; i < 7; ++i) {
        const source = i === 0 || i === 3 ? high : i === 2 || i === 5 ? mid : bass;
        const goal = quiet ? 0 : clamp(.78*source+.14*(bass+high)+.46*hit);
        const p = pressure[i];
        if (dt > 0) {
          const gain = p > goal ? .74*(1-.86*viscosity) : .96*(1-.77*viscosity);
          // Integrate the 30 Hz envelope at the actual display frame rate.
          const k = 1 - Math.pow(1-gain, dt);
          const next = p + (goal-p)*k;
          pressure[i] = next < .0005 ? 0 : next;
          const speed = state.speed*(.77+.21*(i%3))*(1.29-.71*viscosity);
          const distance = goal*dt + (p-goal)*(1-gain)*k/gain;
          if (flow) travel[i] += speed*(8.9*distance + 9.3*hit*dt)*(.65+.55*flow);
        }
        if (pressure[i] > 0) resting = false;
      }
      const idle = resting ? [hue,flow,air,viscosity,fluid,prism].join('/') : '';
      if (idle && idle === lastIdle) return;
      lastIdle = idle;
      g.clearRect(0,0,W,H);
      if (flow > 0) {
        for (const run of sections) {
          const route = run.route;
          paintPipe(run, travel[route], pressure[route], hit, high, flow, air, viscosity, fluid, prism, hue);
        }
        for (const region of [top,left,right]) g.putImageData(region.image, region.x, region.y);
      }
      colour(hue, fluid === 1 ? .29 : .91, rgb, 0);
      const accent = '#' + Array.from(rgb, v => Math.round(v*255).toString(16).padStart(2,'0')).join('');
      meters(g, state, accent);
    };
  };
})();
