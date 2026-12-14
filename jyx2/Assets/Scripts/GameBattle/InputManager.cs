/*
 * 金庸群侠传3D重制版
 * https://github.com/jynew/jynew
 *
 * 这是本开源项目文件头，所有代码均使用MIT协议。
 * 但游戏内资源和第三方插件、dll等请仔细阅读LICENSE相关授权协议文档。
 *
 * 金庸老先生千古！
 */
using Jyx2;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;

//输入管理 主要是输入的一些共有方法
public class InputManager
{
    private static InputManager _instance;
    public static InputManager Instance
    {
        get
        {
            if (_instance == null)
            {
                _instance = new InputManager();
                _instance.Init();
            }
            return _instance;
        }
    }

    private int _groundLayerMask = -1;
    private Camera _cachedCamera;
    private PointerEventData _cachedPointerEventData;
    private readonly List<RaycastResult> _raycastResults = new List<RaycastResult>(8);

    private void Init()
    {
        _groundLayerMask = 1 << LayerMask.NameToLayer("Ground");
    }

    private Camera GetMainCamera()
    {
        if (_cachedCamera == null)
            _cachedCamera = Camera.main;
        return _cachedCamera;
    }

    bool IsPointerOverUIObjectExceptTouchpad()
    {
        var eventSystem = EventSystem.current;
        if (eventSystem == null)
            return false;

        if (_cachedPointerEventData == null || _cachedPointerEventData.currentInputModule != eventSystem.currentInputModule)
            _cachedPointerEventData = new PointerEventData(eventSystem);
        _cachedPointerEventData.position = new Vector2(Input.mousePosition.x, Input.mousePosition.y);
        _raycastResults.Clear();
        eventSystem.RaycastAll(_cachedPointerEventData, _raycastResults);

        if (_raycastResults.Count == 0)
            return false;

        //排除掉touchpad
        if (_raycastResults.Count == 1)
        {
            var hit = _raycastResults[0];
            if (LevelMaster.Instance != null && LevelMaster.Instance.m_TouchPad != null &&
                hit.gameObject == LevelMaster.Instance.m_TouchPad.gameObject)
                return false;
        }

        return true;
    }

    public BattleBlockData GetMouseUpBattleBlock()
    {
        var cam = GetMainCamera();
        if (cam == null || EventSystem.current == null) return null;
        if (Input.GetMouseButtonUp(0) && !IsPointerOverUIObjectExceptTouchpad() && !EventSystem.current.IsPointerOverGameObject())
        {
            Ray ray = cam.ScreenPointToRay(Input.mousePosition);

            //待调整为格子才可以移动
            if (Physics.Raycast(ray, out RaycastHit hitInfo, 100, _groundLayerMask))
            {
                var block = BattleboxHelper.Instance.GetLocationBattleBlock(hitInfo.point);
                if (block != null && block.IsActive && !block.Inaccessible)
                {
                    return block;
                }
            }
        }
        return null;
    }

    public BattleBlockData GetMouseOverBattleBlock()
    {
        var cam = GetMainCamera();
        if (cam == null) return null;
        Ray ray = cam.ScreenPointToRay(Input.mousePosition);
        
        //待调整为格子才可以移动
        if (Physics.Raycast(ray, out RaycastHit hitInfo, 100, _groundLayerMask))
        {
            var block = BattleboxHelper.Instance.GetLocationBattleBlock(hitInfo.point);
            if (block != null && block.IsActive && !block.Inaccessible)
            {
                return block;
            }
        }

        return null;
    }

    public BattleBlockData GetMouseDownBattleBlock()
    {
        var cam = GetMainCamera();
        if (cam == null) return null;
        if (Input.GetMouseButtonDown(0) && !IsPointerOverUIObjectExceptTouchpad())
        {
            Ray ray = cam.ScreenPointToRay(Input.mousePosition);

            //待调整为格子才可以移动
            if (Physics.Raycast(ray, out RaycastHit hitInfo, 100, _groundLayerMask))
            {
                var block = BattleboxHelper.Instance.GetLocationBattleBlock(hitInfo.point);
                if (block != null && block.IsActive && !block.Inaccessible)
                {
                    return block;
                }
            }
        }
        return null;
    }
}
