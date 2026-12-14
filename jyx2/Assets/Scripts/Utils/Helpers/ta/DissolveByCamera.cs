/*
 * 金庸群侠传3D重制版
 * https://github.com/jynew/jynew
 *
 * 这是本开源项目文件头，所有代码均使用MIT协议。
 * 但游戏内资源和第三方插件、dll等请仔细阅读LICENSE相关授权协议文档。
 *
 * 金庸老先生千古！
 */
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

using UnityEngine;
using Random = UnityEngine.Random;

namespace Jyx2
{
    public class DissolveByCamera : MonoBehaviour
    {
        private static readonly int PlayerPosId = Shader.PropertyToID("_PlayerPos");
        private GameObject Player;
        private float _nextFindTime = 0f;
        private Vector3 _lastPos = new Vector3(float.MinValue, float.MinValue, float.MinValue);

        void LateUpdate()
        {
            TrySetPlayer();
        }

        void TrySetPlayer()
        {
            if (Player == null)
            {
                if (Time.unscaledTime < _nextFindTime) return;
                _nextFindTime = Time.unscaledTime + 0.5f;
                var p = RoleHelper.FindPlayer();
                if (p == null) return;
                Player = p.gameObject;
            }

            Vector3 pos = Player.transform.position;
            if ((pos - _lastPos).sqrMagnitude > 0.0001f)
            {
                _lastPos = pos;
                Shader.SetGlobalVector(PlayerPosId, pos);
            }
        }

    }
}
