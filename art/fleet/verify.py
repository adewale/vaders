"""Check the saved scene for broken geometry, loose parts and missing poses.
Run with blender -b Vaders.blend --python-exit-code 1 --python verify.py.
"""

import bpy
import bmesh
from mathutils.bvhtree import BVHTree


def surface(obj, graph, check_edges):
    evaluated = obj.evaluated_get(graph)
    if check_edges:
        mesh = bmesh.new()
        mesh.from_mesh(evaluated.data)
        bad = sum(not edge.is_manifold for edge in mesh.edges)
        mesh.free()
        assert bad == 0, f"{obj.name} has {bad} non-manifold edges"
    verts = [evaluated.matrix_world @ v.co for v in evaluated.data.vertices]
    faces = [p.vertices[:] for p in evaluated.data.polygons]
    return BVHTree.FromPolygons(verts, faces, epsilon=0.001)


def connected_parts(collection, graph, check_edges):
    """Group parts with touching surfaces. Count pieces per ship, not per scene."""
    groups = []
    previous = []
    for obj in collection.objects:
        if obj.type != "MESH":
            continue
        tree = surface(obj, graph, check_edges)
        neighbours = {other for other, surf in previous if tree.overlap(surf)}
        group = {obj}
        for island in list(groups):
            if neighbours & island:
                group.update(island)
                groups.remove(island)
        groups.append(group)
        previous.append((obj, tree))
    return groups


scene = bpy.context.scene
models = [c for c in scene.collection.children if c.name != "Studio"]
assert len(models) == 14
for frame in (1, 7, 11, 23, 30):
    scene.frame_set(frame)
    deps = bpy.context.evaluated_depsgraph_get()
    for collection in models:
        groups = connected_parts(collection, deps, frame == 1)
        name = collection.name
        if name == "Flagship":
            assert len(groups) == 5, (frame, name, len(groups))
            for obj in collection.objects[name].children:
                assert set(obj.children_recursive) in groups, (frame, obj.name)
        else:
            assert len(groups) == 1, (frame, name, [[obj.name for obj in g] for g in groups if len(g) < 10])
    print(f"Frame {frame} passed for all fourteen ships")
scene.frame_set(1)
