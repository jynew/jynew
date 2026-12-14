using System;
using UnityEngine;

namespace SkillEffect
{
    public class GhostItem : MonoBehaviour
    {
        private static readonly int RimColorId = Shader.PropertyToID("_RimColor");

        //持续时间
        public float duration;
        //销毁时间
        public float deleteTime;

        public MeshRenderer meshRenderer;
        public Mesh bakedMesh;
        public Color baseColor;
        public Action<GhostItem> onRecycle;
        private MaterialPropertyBlock _mpb;

        void Update()
        {
            float tempTime = deleteTime - Time.time;
            if (tempTime <= 0)
            {//到时间就回收或销毁
                if (onRecycle != null)
                {
                    onRecycle(this);
                }
                else
                {
                    if (bakedMesh != null) Destroy(bakedMesh);
                    GameObject.Destroy(this.gameObject);
                }
            }
            else if (meshRenderer != null && duration > 0f)
            {
                if (_mpb == null) _mpb = new MaterialPropertyBlock();
                float rate = Mathf.Clamp01(tempTime / duration);
                Color cal = baseColor;
                cal.a *= rate;
                meshRenderer.GetPropertyBlock(_mpb);
                _mpb.SetColor(RimColorId, cal);
                meshRenderer.SetPropertyBlock(_mpb);
            }

        }
    }
}