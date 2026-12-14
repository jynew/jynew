/*
 * 金庸群侠传3D重制版
 * https://github.com/jynew/jynew
 *
 * 这是本开源项目文件头，所有代码均使用MIT协议。
 * 但游戏内资源和第三方插件、dll等请仔细阅读LICENSE相关授权协议文档。
 *
 * 金庸老先生千古！
 */

using UnityEngine;

namespace Jyx2
{
    public class BattleBlockData
    {
        //战场逻辑位置
        public BattleBlockVector BattlePos; 

        //实际对应的世界坐标系的点
        public Vector3 WorldPos; 

        //对应绘制的对象
        public GameObject gameObject;
        public Renderer CachedRenderer;

        //包含有效信息，世界坐标，法线坐标等
        public BattleboxBlock BoxBlock;

        private static readonly int TintColorId = Shader.PropertyToID("_TintColor");
        private static MaterialPropertyBlock _sharedMpb;
        private Color _tintColor = Color.white;

        public Color GetTintColor()
        {
            return _tintColor;
        }

        public void SetTintColor(Color color)
        {
            _tintColor = color;
            var rend = CachedRenderer;
            if (rend == null && gameObject != null)
            {
                var decal = gameObject.GetComponent<ch.sycoforge.Decal.EasyDecal>();
                if (decal != null)
                {
                    rend = decal.DecalRenderer;
                    CachedRenderer = rend;
                }
            }
            if (rend == null) return;
            if (_sharedMpb == null) _sharedMpb = new MaterialPropertyBlock();
            rend.GetPropertyBlock(_sharedMpb);
            _sharedMpb.SetColor(TintColorId, color);
            rend.SetPropertyBlock(_sharedMpb);
        }

        public bool IsActive
        {
            get { return _isActive; }
        }
        private bool _isActive = false;

        public bool Inaccessible { get; internal set; }

        public void Show()
        {
            gameObject.layer = 0;
            foreach(Transform go in gameObject.transform)
            {
                go.gameObject.layer = 0;
            }
            _isActive = true;
        }

        public void Hide()
        {
            gameObject.layer = 17;
            foreach (Transform go in gameObject.transform)
            {
                go.gameObject.layer = 17;
            }
            _isActive = false;
        }
    }
}
