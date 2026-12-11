import type { GeoJSONSourceSpecification, StyleSpecification } from 'maplibre-gl';

type GeoData = GeoJSONSourceSpecification['data'];

const attribution = '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>, <a href="https://docs.overturemaps.org/attribution/" target="_blank" rel="noopener">Overture Maps Foundation</a> · <a href="https://doi.org/10.5281/zenodo.8174931" target="_blank" rel="noopener">Qian Shi et al. (2023)</a>';
const arterialTypes = ['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link'];
const localTypes = ['residential', 'service', 'unclassified', 'living_street', 'pedestrian', 'track', 'services', 'rest_area'];
const pathTypes = ['footway', 'path', 'cycleway', 'steps', 'bridleway'];

/**
 * A single, offline cartographic style for every neighbourhood in the study area.
 * The style uses supplied geometry only. Height is never inferred here: a missing
 * height produces a footprint; height_method / height_source retain provenance.
 */
export function createCityMapStyle(geography: GeoData, boundary: GeoData): StyleSpecification {
  return {
    version: 8,
    metadata: {
      'ecobreath:style': 'city-detail-5.2',
      'ecobreath:height-rule': 'Use supplied height; absent height renders a ground footprint. Illustrative heights are not measurements.',
      'ecobreath:air-insertion-before': 'road-local-edge',
    },
    light: { anchor: 'viewport', color: '#ffffff', intensity: 0.48, position: [1.5, 210, 42] },
    sources: {
      geography: { type: 'geojson', data: geography, attribution, tolerance: 0.15, buffer: 128, maxzoom: 18 },
      district: { type: 'geojson', data: boundary, tolerance: 0.1 },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#edf1ec' } },
      {
        id: 'landuse', type: 'fill', source: 'geography', filter: ['==', 'kind', 'landuse'],
        paint: {
          'fill-color': ['match', ['get', 'subtype'],
            'industrial', '#e0e6e0', 'commercial', '#e9e9e1', 'retail', '#e9e9e1',
            'residential', '#e8eee5', 'farmland', '#e2eadb', 'orchard', '#dce8d3',
            'construction', '#e6e3d8', '#e5ece2'],
          'fill-opacity': 0.9,
        },
      },
      {
        id: 'green', type: 'fill', source: 'geography', filter: ['==', 'kind', 'green'],
        paint: {
          'fill-color': ['match', ['get', 'subtype'],
            'wood', '#bfd2b9', 'forest', '#bfd2b9', 'grass', '#d6e4cb',
            'garden', '#cedec1', 'park', '#ccdfbf', '#cfdfc4'],
          'fill-opacity': 0.95,
        },
      },
      {
        id: 'water-edge', type: 'line', source: 'geography', filter: ['==', 'kind', 'water'],
        paint: { 'line-color': '#8eb8b0', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.65, 14, 1.15, 18, 1.65], 'line-opacity': 0.7 },
      },
      { id: 'water', type: 'fill', source: 'geography', filter: ['==', 'kind', 'water'], paint: { 'fill-color': '#aecfca', 'fill-opacity': 1 } },
      {
        id: 'waterway', type: 'line', source: 'geography', filter: ['==', 'kind', 'waterway'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#a4c8c0', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.35, 13, 1, 16, 3.3, 18, 7] },
      },
      { id: 'district-fill', type: 'fill', source: 'district', paint: { 'fill-color': '#7aa578', 'fill-opacity': 0.025 } },
      {
        id: 'road-local-edge', type: 'line', source: 'geography', minzoom: 11.4,
        filter: ['all', ['==', 'kind', 'road'], ['in', 'subtype', ...localTypes]],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#cad3c8',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11.4, 0.45, 13, 1.2, 15, 3.8, 17, 8, 18.5, 13],
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.4, 0.3, 13, 0.72, 15, 0.95],
        },
      },
      {
        id: 'road-local', type: 'line', source: 'geography', minzoom: 11.4,
        filter: ['all', ['==', 'kind', 'road'], ['in', 'subtype', ...localTypes]],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#fafcf8',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11.4, 0.3, 13, 0.7, 15, 2.7, 17, 6.3, 18.5, 11],
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 11.4, 0.4, 13, 0.9, 15, 1],
        },
      },
      {
        id: 'road-edge', type: 'line', source: 'geography',
        filter: ['all', ['==', 'kind', 'road'], ['in', 'subtype', ...arterialTypes]],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#c8d0c5',
          'line-width': ['interpolate', ['linear'], ['zoom'],
            10, ['match', ['get', 'subtype'], 'motorway', 1.4, 'trunk', 1.2, 'primary', 0.9, 0.65],
            13, ['match', ['get', 'subtype'], 'motorway', 3.5, 'trunk', 3.1, 'primary', 2.8, 'secondary', 2.4, 1.8],
            16, ['match', ['get', 'subtype'], 'motorway', 11, 'trunk', 10, 'primary', 9, 'secondary', 7.5, 6],
            18.5, ['match', ['get', 'subtype'], 'motorway', 25, 'trunk', 23, 'primary', 21, 'secondary', 18, 14]],
          'line-opacity': 0.95,
        },
      },
      {
        id: 'road', type: 'line', source: 'geography',
        filter: ['all', ['==', 'kind', 'road'], ['in', 'subtype', ...arterialTypes]],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['match', ['get', 'subtype'], 'motorway', '#f8f1db', 'motorway_link', '#faf5e4', 'trunk', '#faf4df', 'trunk_link', '#faf6e6', '#fffefa'],
          'line-width': ['interpolate', ['linear'], ['zoom'],
            10, ['match', ['get', 'subtype'], 'motorway', 0.85, 'trunk', 0.75, 'primary', 0.55, 0.35],
            13, ['match', ['get', 'subtype'], 'motorway', 2.6, 'trunk', 2.3, 'primary', 2, 'secondary', 1.7, 1.15],
            16, ['match', ['get', 'subtype'], 'motorway', 9, 'trunk', 8, 'primary', 7, 'secondary', 5.8, 4.5],
            18.5, ['match', ['get', 'subtype'], 'motorway', 22.5, 'trunk', 20.5, 'primary', 18.5, 'secondary', 15.5, 11.5]],
          'line-opacity': 1,
        },
      },
      {
        id: 'road-construction', type: 'line', source: 'geography', minzoom: 14,
        filter: ['all', ['==', 'kind', 'road'], ['in', 'subtype', 'construction', 'planned', 'proposed']],
        paint: { 'line-color': '#b7b9a6', 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.8, 18, 2.2], 'line-dasharray': [2, 2], 'line-opacity': 0.7 },
      },
      {
        id: 'path', type: 'line', source: 'geography', minzoom: 14,
        filter: ['all', ['==', 'kind', 'road'], ['in', 'subtype', ...pathTypes]],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#a2b899', 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.55, 16, 1, 18.5, 1.8],
          'line-dasharray': [2.5, 2], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0.35, 16, 0.7],
        },
      },
      {
        id: 'building-footprints', type: 'fill', source: 'geography', minzoom: 10.8,
        filter: ['==', 'kind', 'building'],
        paint: {
          'fill-color': '#ccd7c9',
          'fill-opacity': ['interpolate', ['linear'], ['zoom'], 10.8, 0.3, 12.5, 0.55, 15, 0.8, 18, 0.88],
        },
      },
      {
        id: 'building-outline', type: 'line', source: 'geography', minzoom: 13,
        filter: ['==', 'kind', 'building'],
        paint: {
          'line-color': '#91a08d', 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.25, 15.5, 0.55, 18.5, 0.8],
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0.16, 15.5, 0.4, 18.5, 0.48],
        },
      },
      {
        id: 'buildings', type: 'fill-extrusion', source: 'geography', minzoom: 12.6,
        filter: ['==', 'kind', 'building'],
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['to-number', ['get', 'height'], 0],
            0, '#e4eae1', 20, '#dee7da', 60, '#d2dfcd', 150, '#c4d5be', 350, '#b3c9ae'],
          'fill-extrusion-height': ['max', 0, ['to-number', ['get', 'height'], 0]],
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': 1,
          'fill-extrusion-vertical-gradient': true,
        },
      },
      { id: 'district-glow', type: 'line', source: 'district', paint: { 'line-color': '#469a80', 'line-width': 5, 'line-opacity': 0.075 } },
      { id: 'district-edge', type: 'line', source: 'district', paint: { 'line-color': '#328b77', 'line-width': 1.3, 'line-opacity': 0.7, 'line-dasharray': [5, 3] } },
    ],
  };
}

export default createCityMapStyle;
