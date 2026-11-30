/* --------------------------------------------------------------------------
   Node grouping

   Re-parents a list of nodes into identity THREE.Group holders keyed by
   keyOf(node.name). The holders sit at the root's identity, and each node is
   attached (not merely added) so its world transform is preserved even when it
   arrives nested under a transformed intermediate parent - nothing moves until
   the slider does.
   -------------------------------------------------------------------------- */

import * as THREE from 'three';

/** Re-parent nodes into identity groups keyed by `keyOf(name)`. */
export function groupNodes(root, nodes, keyOf) {
  const buckets = new Map();
  for (const node of nodes) {
    const key = keyOf(node.name) || node.name;
    let holder = buckets.get(key);
    if (!holder) {
      holder = new THREE.Group();
      holder.name = key;
      root.add(holder);
      buckets.set(key, holder);
    }
    holder.attach(node);
  }
  return [...buckets.values()];
}
