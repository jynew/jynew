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
using Cysharp.Threading.Tasks;
using UnityEngine;
using Jyx2.ResourceManagement;

public class AudioManager
{
    private const int SfxPoolSize = 12;
    private static readonly AudioSource[] _sfxPool = new AudioSource[SfxPoolSize];
    private static int _sfxPoolIndex = 0;
    private static readonly Dictionary<string, AudioClip> _sfxCache = new Dictionary<string, AudioClip>();
    private static string _currentBgmPath;

    //JYX2
    public static void PlayMusic(int id)
    {
        Init();
        if (id == -1)
            return;
        PlayMusicAtPath("Assets/BuildSource/Musics/" + id + ".mp3").Forget();
    }

    public static void PlayMusic(AudioClip audioClip)
    {
        Init();
        if (audioClip != bgmAudioSource.clip)
        {
            _currentBgmPath = null;
            bgmAudioSource.clip = audioClip;
            bgmAudioSource.Play();
        }
    }

    public static void StopMusic()
    {
        Init();
        _currentBgmPath = null;
        if (bgmAudioSource != null)
        {
            bgmAudioSource.Stop();
        }
    }

    public static async UniTask PlayMusicAtPath(string path)
    {
        Init();
        if (string.IsNullOrEmpty(path))
        {
            return;
        }

        if (_currentBgmPath == path && bgmAudioSource.isPlaying)
        {
            return;
        }

        var audioClip = await ResLoader.LoadAsset<AudioClip>(path);

        if (audioClip != null)
        {
            _currentBgmPath = path;
            bgmAudioSource.clip = audioClip;
            bgmAudioSource.Play();
        }
    }

    private static GameObject _audioRoot = null;
    private static AudioSource _bgmAudioSource = null;

    private static AudioSource bgmAudioSource
    {
        get
        {
            if (_bgmAudioSource == null)
            {
                _audioRoot = new GameObject("[AudioManager]");
                GameObject.DontDestroyOnLoad(_audioRoot);
                _bgmAudioSource = _audioRoot.AddComponent<AudioSource>();
                _bgmAudioSource.loop = true;
            }

            return _bgmAudioSource;
        }
    }

    private static bool _hasInitialized = false;

    private static void Init()
    {
        if (_hasInitialized)
            return;
        //音效初始化可能会在游戏设置前，这里需要先初始化下游戏设置
        GameSettingManager.Init();
        GameSettingManager.SubscribeEnforceEvent(
            GameSettingManager.Catalog.Volume, (volume) => { bgmAudioSource.volume = (float)volume; },
            true);
        _hasInitialized = true;
    }

    public static AudioClip GetCurrentMusic()
    {
        Init();
        return bgmAudioSource.clip;
    }

    private static AudioSource GetNextSfxSource()
    {
        var _ = bgmAudioSource; // ensure _audioRoot exists
        var src = _sfxPool[_sfxPoolIndex];
        if (src == null)
        {
            var child = new GameObject($"SfxSource_{_sfxPoolIndex}");
            child.transform.SetParent(_audioRoot.transform, false);
            src = child.AddComponent<AudioSource>();
            src.playOnAwake = false;
            src.spatialBlend = 0f;
            _sfxPool[_sfxPoolIndex] = src;
        }
        _sfxPoolIndex = (_sfxPoolIndex + 1) % SfxPoolSize;
        return src;
    }

    public static void PlayClipAtPoint(AudioClip clip, Vector3 position)
    {
        if (clip == null) return;
        Init();
        var soundEffectVolume = (float)GameSettingManager.settings[GameSettingManager.Catalog.SoundEffect];
        var src = GetNextSfxSource();
        src.transform.position = position;
        src.PlayOneShot(clip, soundEffectVolume);
    }

    public static async UniTask PlayClipAtPoint(string path, Vector3 position)
    {
        if (string.IsNullOrEmpty(path)) return;
        Init();
        if (!_sfxCache.TryGetValue(path, out var clip) || clip == null)
        {
            clip = await ResLoader.LoadAsset<AudioClip>(path);
            if (clip != null)
            {
                _sfxCache[path] = clip;
            }
        }
        if (clip != null)
        {
            PlayClipAtPoint(clip, position);
        }
    }
}