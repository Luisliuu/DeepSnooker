// The same colour swatches drive the resin, the 2D player and the tip dial.
// Keep this module independent of WebGL so that the flat view stays lightweight.
const tones={
  white: ['#fffefd','#f1ebda'],
  ivory: ['#fff8e6','#f2e2be'],
  cream: ['#ffe9ad','#efd195']
};

export function cueColour({cueTone,cueWear}={}){
  const pair=Object.hasOwn(tones,cueTone)?tones[cueTone]:tones.ivory;
  return pair[cueWear==='used'?1:0]
}
