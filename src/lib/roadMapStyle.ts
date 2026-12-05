import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';

const ATTRIBUTION =
  '<a href="https://openfreemap.org/" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noopener noreferrer">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>';

const JAPANESE_NAME_EXPRESSION = [
  'coalesce',
  ['get', 'name:ja'],
  ['get', 'name:nonlatin'],
  ['get', 'name'],
];

function isNameLabelExpression(value: unknown): boolean {
  if (!value) return false;
  const serialized = JSON.stringify(value);
  return (
    serialized.includes('"name"') ||
    serialized.includes('"name:nonlatin"') ||
    serialized.includes('"name:latin"')
  );
}

/**
 * フィルターが新しい書き方（式）かどうか。MapLibre 自身の判定と同じ考え方で、
 * 先頭の演算子と引数の形から決める（文字列に "get" が含まれるか、では決めない。
 * [">=", ["zoom"], 14] のように get を使わない式もあるため）。
 */
function isExpressionFilter(filter: unknown): boolean {
  if (typeof filter === 'boolean') return true;
  if (!Array.isArray(filter) || filter.length === 0) return false;
  const [operator, first, second] = filter as unknown[];
  switch (operator) {
    case 'has':
      return filter.length >= 2 && first !== '$id' && first !== '$type';
    case 'in':
      return (
        filter.length >= 3 &&
        (typeof first !== 'string' || Array.isArray(second))
      );
    case '!in':
    case '!has':
    case 'none':
      return false;
    case '==':
    case '!=':
    case '>':
    case '>=':
    case '<':
    case '<=':
      return (
        filter.length !== 3 || Array.isArray(first) || Array.isArray(second)
      );
    case 'any':
    case 'all':
      // 1つでも古い書き方が入っていれば、全体を古い書き方として扱う
      return filter.slice(1).every((item) => isExpressionFilter(item));
    default:
      return true;
  }
}

/**
 * 施設の記号・名前のレイヤーから駐車場を外す（2026-12-05 オーナー決定：地図の上で邪魔になるため）。
 * OpenFreeMap の施設データでは、駐車場は class または subclass が parking。
 */
function withoutParking(filter: unknown): unknown {
  // 配列でも真偽値でもないフィルターは形が分からないので、変えずに返す（駐車場を外さないほうへ倒す）
  if (
    filter !== undefined &&
    !Array.isArray(filter) &&
    typeof filter !== 'boolean'
  )
    return filter;
  // 古い書き方（["==", "class", ...]）のフィルターには、同じ古い書き方で足す。
  // 新旧を混ぜると MapLibre がフィルターをエラーにする。
  const legacy = filter !== undefined && !isExpressionFilter(filter);
  const notParking = legacy
    ? [
        ['!=', 'class', 'parking'],
        ['!=', 'subclass', 'parking'],
      ]
    : [
        ['!=', ['get', 'class'], 'parking'],
        ['!=', ['get', 'subclass'], 'parking'],
      ];
  return filter === undefined
    ? ['all', ...notParking]
    : ['all', filter, ...notParking];
}

function createTerrainReliefLayer(): LayerSpecification {
  return {
    id: 'terrain-relief',
    type: 'raster',
    source: 'ne2_shaded',
    paint: {
      'raster-resampling': 'linear',
      'raster-opacity': [
        'interpolate',
        ['linear'],
        ['zoom'],
        0,
        0.52,
        6,
        0.38,
        10,
        0.24,
        14,
        0.08,
      ],
      'raster-contrast': 0.18,
      'raster-saturation': -0.25,
    },
  };
}

function createRockLayer(): LayerSpecification {
  return {
    id: 'landcover-rock',
    type: 'fill',
    source: 'openmaptiles',
    'source-layer': 'landcover',
    filter: ['==', ['get', 'class'], 'rock'],
    paint: {
      'fill-color': '#e4e2dc',
      'fill-opacity': 0.55,
    },
  };
}

function createWetlandLayer(): LayerSpecification {
  return {
    id: 'landcover-wetland',
    type: 'fill',
    source: 'openmaptiles',
    'source-layer': 'landcover',
    filter: ['==', ['get', 'class'], 'wetland'],
    paint: {
      'fill-color': '#d4eadf',
      'fill-opacity': 0.5,
    },
  };
}

function createMountainPeakLayer(): LayerSpecification {
  return {
    id: 'mountain-peak-label',
    type: 'symbol',
    source: 'openmaptiles',
    'source-layer': 'mountain_peak',
    minzoom: 9,
    layout: {
      'text-field': [
        'case',
        ['has', 'ele'],
        [
          'concat',
          '▲ ',
          [
            'coalesce',
            ['get', 'name:ja'],
            ['get', 'name:nonlatin'],
            ['get', 'name'],
          ],
          '\n',
          ['to-string', ['round', ['get', 'ele']]],
          'm',
        ],
        [
          'concat',
          '▲ ',
          [
            'coalesce',
            ['get', 'name:ja'],
            ['get', 'name:nonlatin'],
            ['get', 'name'],
          ],
        ],
      ],
      'text-font': ['Noto Sans Regular'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 9, 9.5, 13, 11.5],
      'text-max-width': 8,
      'text-padding': 4,
    },
    paint: {
      'text-color': [
        'interpolate',
        ['linear'],
        ['coalesce', ['get', 'ele'], 0],
        0,
        '#6f8573',
        800,
        '#536e58',
        2000,
        '#364f3b',
      ],
      'text-halo-color': 'rgba(255, 255, 255, 0.85)',
      'text-halo-width': 1.2,
    },
  } as LayerSpecification;
}

function tuneLayerStyle(layer: LayerSpecification): LayerSpecification {
  const id = layer.id;

  if (layer.type === 'background') {
    return {
      ...layer,
      paint: { ...layer.paint, 'background-color': '#f1f3f4' },
    };
  }

  if (layer.type === 'fill') {
    if (id === 'park') {
      return {
        ...layer,
        paint: {
          ...layer.paint,
          'fill-color': '#c3ecb2',
          'fill-opacity': 0.8,
        },
      };
    }
    if (id === 'landcover-wood') {
      return {
        ...layer,
        paint: {
          ...layer.paint,
          'fill-color': '#b7deb0',
          'fill-opacity': 0.58,
        },
      };
    }
    if (id === 'landcover-grass' || id === 'landcover-grass-park') {
      return {
        ...layer,
        paint: {
          ...layer.paint,
          'fill-color': '#ccebc5',
          'fill-opacity': 0.65,
        },
      };
    }
    if (id === 'landcover-sand') {
      return {
        ...layer,
        paint: {
          ...layer.paint,
          'fill-color': '#f3ebd3',
          'fill-opacity': 0.78,
        },
      };
    }
    if (id === 'water' || id === 'water-intermittent') {
      return {
        ...layer,
        paint: { ...layer.paint, 'fill-color': '#aadaff' },
      };
    }
    if (id === 'building' || id === 'building-top') {
      return {
        ...layer,
        paint: {
          ...layer.paint,
          'fill-color': id === 'building-top' ? '#e8eaed' : '#e1e4e8',
          ...(id === 'building' ? { 'fill-outline-color': '#d2d6dc' } : {}),
        },
      };
    }
    if (id === 'landuse-residential' || id === 'landuse-suburb') {
      return {
        ...layer,
        paint: {
          ...layer.paint,
          'fill-color': '#edeff2',
          'fill-opacity': 0.65,
        },
      };
    }
    if (id === 'landuse-commercial') {
      return {
        ...layer,
        paint: {
          ...layer.paint,
          'fill-color': '#f5efe6',
          'fill-opacity': 0.65,
        },
      };
    }
    if (id === 'landuse-hospital') {
      return {
        ...layer,
        paint: {
          ...layer.paint,
          'fill-color': '#f8e6e6',
          'fill-opacity': 0.75,
        },
      };
    }
    if (id === 'landuse-school') {
      return {
        ...layer,
        paint: {
          ...layer.paint,
          'fill-color': '#f4f0e1',
          'fill-opacity': 0.75,
        },
      };
    }
  }

  if (layer.type === 'line') {
    if (id.startsWith('waterway')) {
      return {
        ...layer,
        paint: { ...layer.paint, 'line-color': '#99c8f2' },
      };
    }
    if (
      id === 'highway-minor' ||
      id === 'bridge-minor' ||
      id === 'tunnel-minor'
    ) {
      return {
        ...layer,
        paint: { ...layer.paint, 'line-color': '#ffffff' },
      };
    }
    if (
      id === 'highway-minor-casing' ||
      id === 'bridge-minor-casing' ||
      id === 'tunnel-minor-casing'
    ) {
      return {
        ...layer,
        paint: { ...layer.paint, 'line-color': '#dadce0' },
      };
    }
    if (
      id === 'highway-secondary-tertiary' ||
      id === 'bridge-secondary-tertiary' ||
      id === 'tunnel-secondary-tertiary'
    ) {
      return {
        ...layer,
        paint: { ...layer.paint, 'line-color': '#ffffff' },
      };
    }
    if (
      id === 'highway-secondary-tertiary-casing' ||
      id === 'bridge-secondary-tertiary-casing' ||
      id === 'tunnel-secondary-tertiary-casing'
    ) {
      return {
        ...layer,
        paint: { ...layer.paint, 'line-color': '#cfd4da' },
      };
    }
    if (
      id === 'highway-primary' ||
      id === 'highway-trunk' ||
      id === 'highway-link' ||
      id === 'bridge-trunk-primary' ||
      id === 'bridge-link' ||
      id === 'tunnel-trunk-primary' ||
      id === 'tunnel-link'
    ) {
      return {
        ...layer,
        paint: { ...layer.paint, 'line-color': '#fde293' },
      };
    }
    if (
      id === 'highway-primary-casing' ||
      id === 'highway-trunk-casing' ||
      id === 'highway-link-casing' ||
      id === 'bridge-trunk-primary-casing' ||
      id === 'bridge-link-casing' ||
      id === 'tunnel-trunk-primary-casing' ||
      id === 'tunnel-link-casing'
    ) {
      return {
        ...layer,
        paint: { ...layer.paint, 'line-color': '#e8be5a' },
      };
    }
    if (
      id === 'highway-motorway' ||
      id === 'highway-motorway-link' ||
      id === 'bridge-motorway' ||
      id === 'bridge-motorway-link' ||
      id === 'tunnel-motorway' ||
      id === 'tunnel-motorway-link'
    ) {
      return {
        ...layer,
        paint: { ...layer.paint, 'line-color': '#f9c968' },
      };
    }
    if (
      id === 'highway-motorway-casing' ||
      id === 'highway-motorway-link-casing' ||
      id === 'bridge-motorway-casing' ||
      id === 'bridge-motorway-link-casing' ||
      id === 'tunnel-motorway-casing' ||
      id === 'tunnel-motorway-link-casing'
    ) {
      return {
        ...layer,
        paint: { ...layer.paint, 'line-color': '#e09c35' },
      };
    }
  }

  if (layer.type === 'symbol') {
    const layout = layer.layout;
    const isPoi = id.startsWith('poi_r');
    const nextLayout =
      layout &&
      'text-field' in layout &&
      isNameLabelExpression(layout['text-field'])
        ? { ...layout, 'text-field': JAPANESE_NAME_EXPRESSION }
        : layout;
    const nextPaint = isPoi
      ? {
          ...layer.paint,
          'text-opacity': 0.82,
          'icon-opacity': 0.78,
        }
      : layer.paint;

    return {
      ...layer,
      ...(nextLayout ? { layout: nextLayout } : {}),
      ...(nextPaint ? { paint: nextPaint } : {}),
      ...('source-layer' in layer && layer['source-layer'] === 'poi'
        ? { filter: withoutParking(layer.filter) }
        : {}),
    } as LayerSpecification;
  }

  return layer;
}

export function googleLikeMapStyle(
  style: StyleSpecification,
): StyleSpecification {
  const tunedLayers = style.layers.map(tuneLayerStyle);
  const existingIds = new Set(tunedLayers.map((layer) => layer.id));

  const sources: StyleSpecification['sources'] = {
    ...(existingIds.has('terrain-relief') || 'ne2_shaded' in style.sources
      ? {}
      : {
          ne2_shaded: {
            type: 'raster',
            tiles: [
              'https://tiles.openfreemap.org/natural_earth/ne2sr/{z}/{x}/{y}.png',
            ],
            tileSize: 256,
            maxzoom: 6,
          },
        }),
    ...Object.fromEntries(
      Object.entries(style.sources).map(([id, source]) => [
        id,
        id === 'openmaptiles'
          ? { ...source, attribution: ATTRIBUTION }
          : source,
      ]),
    ),
  };

  const layers: LayerSpecification[] = [];
  let terrainInserted = existingIds.has('terrain-relief');
  let rockWetlandInserted =
    existingIds.has('landcover-rock') && existingIds.has('landcover-wetland');

  for (const layer of tunedLayers) {
    if (
      !terrainInserted &&
      (layer.id === 'waterway_tunnel' || layer.id === 'water')
    ) {
      layers.push(createTerrainReliefLayer());
      terrainInserted = true;
    }
    if (!rockWetlandInserted && layer.id === 'water') {
      if (!existingIds.has('landcover-rock')) layers.push(createRockLayer());
      if (!existingIds.has('landcover-wetland'))
        layers.push(createWetlandLayer());
      rockWetlandInserted = true;
    }
    layers.push(layer);
  }

  if (!terrainInserted) {
    layers.unshift(createTerrainReliefLayer());
  }
  if (!rockWetlandInserted) {
    if (!existingIds.has('landcover-rock')) layers.push(createRockLayer());
    if (!existingIds.has('landcover-wetland'))
      layers.push(createWetlandLayer());
  }
  if (!existingIds.has('mountain-peak-label') && 'openmaptiles' in sources) {
    layers.push(createMountainPeakLayer());
  }

  return { ...style, sources, layers };
}
