export function courseAddress(venue) {
 const name=String(venue||'').trim().toLowerCase().replace(/[ -]+/g,' ');
 if(['suchet','dojo suchet'].includes(name))return '1 square Henry-Bataille, 75016 Paris';
 if(['st jean','st jean de passy','saint jean de passy'].includes(name))return '72 rue Raynouard, 75016 Paris';
 return '';
}
export function courseDirections(venue) {
 const address=courseAddress(venue);
 if(!address)return '';
 const url=new URL('https://www.google.com/maps/dir/');
 url.searchParams.set('api','1');
 url.searchParams.set('destination',address);
 return url.href;
}
export const trialKit='Prévoyez une tenue de sport et de l’eau. Présentez-vous à l’enseignant en arrivant.';
