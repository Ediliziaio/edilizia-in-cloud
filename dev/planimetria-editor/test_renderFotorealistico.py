"""Regressioni con l'importatore glTF reale.

Eseguire: Blender --background --python dev/planimetria-editor/test_renderFotorealistico.py
"""

import json
from pathlib import Path
import struct
import sys
import tempfile
import unittest

import bpy

sys.path.insert(0, str(Path(__file__).parent))
from renderFotorealistico import verifica_geometria


def modello(file, componente=5123, posa=False, indicizzato=True):
    # POSITION include un vertice di un'altra parte del modello: non compare
    # negli indici e non viene disegnato né dal visore né da Blender.
    punti = [(0, 0, 0), (1, 0, 0), (0, 1, 0), (90, 80, 70)]
    dati = b"\0" * 4 + b"".join(struct.pack("<ffff", *p, 123) for p in punti)
    formato = {5121: "B", 5123: "H", 5125: "I"}[componente]
    indici = struct.pack("<" + formato * 3, 0, 1, 2)
    nodo = {"name": "Parte di catalogo", "mesh": 0, "extras": {"id": "parte"}}
    if posa:
        nodo.update(translation=[8, 2, -5], rotation=[0, .3826834323650898, 0, .9238795325112867], scale=[2, 3, 4])
    schema = {
        "asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [nodo],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, **({"indices": 1} if indicizzato else {})}]}],
        "accessors": [
            {"bufferView": 0, "byteOffset": 4, "componentType": 5126, "count": 4 if indicizzato else 3,
             "type": "VEC3", "min": [0, 0, 0], "max": [90, 80, 70] if indicizzato else [1, 1, 0]},
            {"bufferView": 1, "componentType": componente, "count": 3, "type": "SCALAR"},
        ],
        "bufferViews": [{"buffer": 0, "byteLength": len(dati), "byteStride": 16, "target": 34962},
                        {"buffer": 0, "byteOffset": len(dati), "byteLength": len(indici), "target": 34963}],
        "buffers": [{"byteLength": len(dati) + len(indici)}],
    }
    testo = json.dumps(schema).encode()
    testo += b" " * (-len(testo) % 4)
    binario = dati + indici
    binario += b"\0" * (-len(binario) % 4)
    file.write_bytes(struct.pack("<III", 0x46546C67, 2, 28 + len(testo) + len(binario))
                     + struct.pack("<II", len(testo), 0x4E4F534A) + testo
                     + struct.pack("<II", len(binario), 0x004E4942) + binario)


class FedeltaGeometria(unittest.TestCase):
    def importa(self, file):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(file), merge_vertices=False)
        bpy.context.view_layer.update()
        return bpy.context.scene.objects

    def test_indici_condivisi_pose_e_accessor_interlacciati(self):
        with tempfile.TemporaryDirectory() as cartella:
            file = Path(cartella) / "catalogo.glb"
            for componente in (5121, 5123, 5125):
                for posa in (False, True):
                    with self.subTest(componente=componente, posa=posa):
                        modello(file, componente, posa)
                        oggetti = self.importa(file)
                        self.assertEqual(len(oggetti[0].data.vertices), 3)
                        verifica_geometria(file, oggetti)
                        # Un millimetro sul vertice disegnato deve ancora bloccare il render.
                        oggetti[0].data.vertices[0].co.x += .001
                        with self.assertRaisesRegex(ValueError, "Coordinate 3D diverse"):
                            verifica_geometria(file, oggetti)

    def test_non_indicizzato_rispetta_count_accessor(self):
        with tempfile.TemporaryDirectory() as cartella:
            file = Path(cartella) / "triangolo.glb"
            modello(file, indicizzato=False)
            verifica_geometria(file, self.importa(file))


if __name__ == "__main__":
    risultato = unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(FedeltaGeometria))
    if not risultato.wasSuccessful():
        raise SystemExit(1)
