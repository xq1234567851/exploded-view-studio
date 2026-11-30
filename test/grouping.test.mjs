import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { groupNodes } from '../src/grouping.js';

function makeNode(name, position = [0, 0, 0]) {
  const node = new THREE.Group();
  node.name = name;
  node.position.set(...position);
  return node;
}

test('groupNodes buckets nodes by key and names the holders', () => {
  const root = new THREE.Group();
  const nodes = [
    makeNode('Arm_L'),
    makeNode('Arm_R'),
    makeNode('Leg_L'),
    makeNode('Leg_R'),
  ];
  const holders = groupNodes(root, nodes, (name) => name.replace(/_.*/, ''));
  assert.deepEqual(
    holders.map((holder) => holder.name),
    ['Arm', 'Leg']
  );
  for (const holder of holders) {
    assert.equal(holder.parent, root);
    assert.equal(holder.position.lengthSq(), 0);
    // Identity quaternion is (0, 0, 0, 1), so compare against a fresh one.
    assert.ok(holder.quaternion.equals(new THREE.Quaternion()));
  }
  assert.equal(nodes[0].parent, holders[0]);
  assert.equal(nodes[1].parent, holders[0]);
  assert.equal(nodes[2].parent, holders[1]);
});

test('groupNodes keeps insertion order of first appearance', () => {
  const root = new THREE.Group();
  const nodes = [makeNode('B'), makeNode('A'), makeNode('B2')];
  const holders = groupNodes(root, nodes, (name) => (name.startsWith('B') ? 'B' : 'A'));
  assert.deepEqual(
    holders.map((holder) => holder.name),
    ['B', 'A']
  );
});

test('groupNodes falls back to the node name when keyOf is falsy', () => {
  const root = new THREE.Group();
  const nodes = [makeNode('Alpha'), makeNode('Beta')];
  const holders = groupNodes(root, nodes, () => '');
  assert.deepEqual(
    holders.map((holder) => holder.name),
    ['Alpha', 'Beta']
  );
  assert.equal(nodes[0].parent, holders[0]);
});

test('groupNodes preserves world transforms of nodes and their children', () => {
  const root = new THREE.Group();
  const node = new THREE.Group();
  node.name = 'NodeA';
  node.position.set(1, 2, 3);
  node.rotation.set(0.3, 0.4, 0.5);
  const child = new THREE.Group();
  child.position.set(5, 0, -2);
  node.add(child);
  root.add(node);
  root.updateMatrixWorld(true);

  const worldBefore = child.getWorldPosition(new THREE.Vector3());
  const quatBefore = node.getWorldQuaternion(new THREE.Quaternion());

  const holders = groupNodes(root, [node], () => 'cluster');
  root.updateMatrixWorld(true);

  assert.equal(holders.length, 1);
  const worldAfter = child.getWorldPosition(new THREE.Vector3());
  const quatAfter = node.getWorldQuaternion(new THREE.Quaternion());
  assert.ok(worldAfter.distanceTo(worldBefore) < 1e-9);
  assert.ok(Math.abs(quatAfter.angleTo(quatBefore)) < 1e-9);
});

test('groupNodes preserves world transforms for nodes nested under a transformed parent', () => {
  // attach() (not add()) must keep the world pose even when the node arrives
  // under an intermediate parent carrying rotation + non-uniform scale.
  const root = new THREE.Group();
  const mid = new THREE.Group();
  mid.rotation.set(0.2, 0.7, -0.4);
  mid.scale.set(2, 0.5, 3);
  mid.position.set(4, -1, 2);
  root.add(mid);
  const node = new THREE.Group();
  node.name = 'Nested';
  node.position.set(1, 0, 0);
  node.rotation.set(0.1, 0.2, 0.3);
  mid.add(node);
  root.updateMatrixWorld(true);
  const worldBefore = node.getWorldPosition(new THREE.Vector3());

  groupNodes(root, [node], () => 'cluster');
  root.updateMatrixWorld(true);

  const worldAfter = node.getWorldPosition(new THREE.Vector3());
  assert.ok(worldAfter.distanceTo(worldBefore) < 1e-9);
});
