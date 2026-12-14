using System;
using UnityEngine;
using System.Collections;
using System.Collections.Generic;

namespace SkillEffect
{
    public class GhostShadow : MonoBehaviour
    {
        //持续时间
        public float m_fDuration = 2f;

        //创建新残影间隔
        public float m_fInterval = 0.1f;

        //X-ray
        private Shader m_GhostShader;

        //开关残影效果
        public bool m_bOpenGhost = false;

        //边缘颜色强度
        [Range(-1, 2)] public float m_fIntension = 1;

        //边缘颜色
        public Color m_Color = Color.blue;

        private const int MaxPoolSize = 24;
        private static readonly int RimColorId = Shader.PropertyToID("_RimColor");
        private static readonly int RimIntensityId = Shader.PropertyToID("_RimIntensity");

        //网格数据
        private readonly List<SkinnedMeshRenderer> m_MeshRenders = new List<SkinnedMeshRenderer>();
        private readonly Queue<GhostItem> _pool = new Queue<GhostItem>();
        private readonly List<GhostItem> _allSpawned = new List<GhostItem>();
        private Material _ghostMaterial;
        private MaterialPropertyBlock _mpb;

        private float lastTime = 0;

        void Start()
        {
            m_GhostShader = Shader.Find("SkillEffect/GhostShadow");
            if (m_GhostShader != null)
            {
                _ghostMaterial = new Material(m_GhostShader);
            }
            _mpb = new MaterialPropertyBlock();

            m_MeshRenders.Clear();
            foreach (var mesh in this.GetComponentsInChildren<SkinnedMeshRenderer>())
            {
                if (mesh.sharedMesh == null) continue;
                if (mesh.sharedMaterials == null || mesh.sharedMaterials.Length == 0) continue;

                m_MeshRenders.Add(mesh);
                break;
            }
        }

        private void RecycleItem(GhostItem item)
        {
            if (item == null) return;
            item.gameObject.SetActive(false);
            if (_pool.Count < MaxPoolSize)
            {
                _pool.Enqueue(item);
            }
            else
            {
                _allSpawned.Remove(item);
                if (item.bakedMesh != null) Destroy(item.bakedMesh);
                Destroy(item.gameObject);
            }
        }

        private void OnDestroy()
        {
            for (int i = 0; i < _allSpawned.Count; i++)
            {
                var item = _allSpawned[i];
                if (item == null) continue;
                if (item.bakedMesh != null) Destroy(item.bakedMesh);
                if (item.gameObject != null) Destroy(item.gameObject);
            }
            _allSpawned.Clear();
            _pool.Clear();
            if (_ghostMaterial != null)
            {
                Destroy(_ghostMaterial);
                _ghostMaterial = null;
            }
        }

        void Update()
        {
            if (!m_bOpenGhost || m_MeshRenders == null || _ghostMaterial == null)
                return;

            if (Time.time - lastTime < m_fInterval)
            {
                //残影间隔时间
                return;
            }

            lastTime = Time.time;

            for (int i = 0; i < m_MeshRenders.Count; ++i)
            {
                var meshRender = m_MeshRenders[i];
                if (meshRender == null) continue;

                GhostItem item = null;
                while (_pool.Count > 0 && item == null)
                {
                    item = _pool.Dequeue();
                }

                Mesh mesh;
                MeshRenderer meshRen;
                if (item == null)
                {
                    GameObject go = new GameObject();
                    go.hideFlags = HideFlags.HideAndDontSave;
                    item = go.AddComponent<GhostItem>();
                    mesh = new Mesh();
                    var filter = go.AddComponent<MeshFilter>();
                    filter.sharedMesh = mesh;
                    meshRen = go.AddComponent<MeshRenderer>();
                    meshRen.sharedMaterial = _ghostMaterial;
                    item.bakedMesh = mesh;
                    item.meshRenderer = meshRen;
                    item.onRecycle = RecycleItem;
                    _allSpawned.Add(item);
                }
                else
                {
                    mesh = item.bakedMesh;
                    mesh.Clear(false);
                    meshRen = item.meshRenderer;
                    meshRen.sharedMaterial = _ghostMaterial;
                }

                try
                {
                    meshRender.BakeMesh(mesh);
                }
                catch (Exception e)
                {
                    Debug.LogError($"严重错误：{e}");
                }

                item.duration = m_fDuration;
                item.deleteTime = Time.time + m_fDuration;
                item.baseColor = m_Color;

                _mpb.Clear();
                _mpb.SetColor(RimColorId, m_Color);
                _mpb.SetFloat(RimIntensityId, m_fIntension);
                meshRen.SetPropertyBlock(_mpb);

                var transform1 = meshRender.transform;
                var goTransform = item.transform;
                goTransform.localScale = transform1.localScale;
                goTransform.position = transform1.position;
                goTransform.rotation = transform1.rotation;
                item.gameObject.SetActive(true);
            }

        }
    }
}