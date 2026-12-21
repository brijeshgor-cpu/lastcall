// TfL line colours (TfL colour standard). Used as small line markers next to names only.
export const LINE_COLOURS = {
  bakerloo: '#B36305', central: '#E32017', circle: '#FFD300', district: '#00782A',
  'hammersmith-city': '#F3A9BB', jubilee: '#A0A5A9', metropolitan: '#9B0056', northern: '#000000',
  piccadilly: '#003688', victoria: '#0098D4', 'waterloo-city': '#95CDBA',
  elizabeth: '#6950A1', dlr: '#00A4A7', tram: '#5FB526', 'london-cable-car': '#E21836',
  liberty: '#5D6061', lioness: '#FAA61A', mildmay: '#0077AD', suffragette: '#5BBD72',
  weaver: '#823A62', windrush: '#ED1B00', 'london-overground': '#EE7C0E',
};
export const MODE_COLOURS = {
  tube: '#5C6B7A', overground: '#EE7C0E', 'elizabeth-line': '#6950A1', dlr: '#00A4A7',
  tram: '#5FB526', 'national-rail': '#8A8F98', bus: '#DC241F', walking: 'transparent',
};
export const MODE_NAMES = {
  tube: 'Underground', overground: 'Overground', 'elizabeth-line': 'Elizabeth line', dlr: 'DLR',
  tram: 'Trams', 'national-rail': 'National Rail', bus: 'Bus', walking: 'Walk',
};
export function lineColour(lineId, mode) {
  return LINE_COLOURS[lineId] || MODE_COLOURS[mode] || '#8A8F98';
}
