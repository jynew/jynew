using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using CSObjectWrapEditor;
using Jyx2.MOD.ModV2;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;
using Tools = Jyx2.Middleware.Tools;

namespace Editor
{
    /// <summary>
    /// 打包工具
    ///
    /// 知大虾 2022/12/03 整体重构
    ///
    /// - 所有的ab包临时生成在_tempAbDir目录中，按不同平台区分
    /// - 不同平台的ab包如果没有修改，不会重复进行生成，这样可以提高打包效率
    /// - 所有勾选“原生MOD”的模组，将会随包发布（在Assert/Mods/{Your Mod Id}/ModSetting.asset中进行配置）
    /// 
    /// </summary>
    public class JynewBuilder
    {
        private string _tempAbDir = "ModBuild";
        private const string StreamingAssetsDir = "Assets/StreamingAssets";

        public void Build(BuildTarget target, string defaultDirName, string defaultBuildFileName, BuildOptions options = BuildOptions.None)
        {
            string path = EditorUtility.SaveFolderPanel("选择输出目录", "..", defaultDirName);
            if (string.IsNullOrEmpty(path))
                return;

            BuildToPath(target, path, defaultBuildFileName, options, openExplorer: true, generateXLua: true);
        }

        public bool BuildToPath(BuildTarget target, string path, string defaultBuildFileName, BuildOptions options = BuildOptions.None, bool openExplorer = true, bool generateXLua = true)
        {
            if (string.IsNullOrEmpty(path))
            {
                Debug.LogError("打包失败：输出路径为空");
                return false;
            }

            _tempAbDir = Path.Combine("ModBuild", target.ToString());
            if (!Directory.Exists(_tempAbDir))
            {
                Directory.CreateDirectory(_tempAbDir);
            }

            try
            {
                Directory.CreateDirectory(path);

                var targetGroup = BuildPipeline.GetBuildTargetGroup(target);
                if (EditorUserBuildSettings.activeBuildTarget != target)
                {
                    EditorUserBuildSettings.SwitchActiveBuildTarget(targetGroup, target);
                }

                //设置版本号
                string currentDate = DateTime.Now.ToString("yyyyMMdd");
                PlayerSettings.bundleVersion = currentDate;

                //清空StreamingAssets目录
                if (Directory.Exists(StreamingAssetsDir))
                {
                    Directory.Delete(StreamingAssetsDir, true);
                }
                Directory.CreateDirectory(StreamingAssetsDir);

                //生成原生MOD的索引文件
                var nativeMods = BuildNativeModsIndexFiles(target);
                if (nativeMods.Count < 3 || !nativeMods.Contains("jyx2") || !nativeMods.Contains("sample") || !nativeMods.Contains("xiastart_roguelike"))
                {
                    throw new Exception($"期望包含全部3个原生MOD (jyx2, sample, xiastart_roguelike)，实际仅找到 ({nativeMods.Count}): [{string.Join(", ", nativeMods)}]");
                }

                //生成xlua
                if (generateXLua)
                {
                    Generator.GenAll();
                    EditorUtility.RequestScriptReload();
                }

                //在临时目录生成ab包
                GenerateAssetBundlesInTempDirectory(target);

                //拷贝主文件
                DoCopyCoreAssetBundles();

                //拷贝MOD文件
                DoCopyNativeModFiles(nativeMods);

                AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);

                //打包
                string buildPath = string.IsNullOrEmpty(defaultBuildFileName) ? path : Path.Combine(path, defaultBuildFileName);
                BuildReport report = BuildPipeline.BuildPlayer(EditorBuildSettings.scenes, buildPath, target, options);
                var summary = report.summary;
                Debug.Log($"[JynewBuilder] BuildReport result={summary.result}, errors={summary.totalErrors}, warnings={summary.totalWarnings}, size={summary.totalSize}, time={summary.totalTime.TotalSeconds:F1}s, path={buildPath}");

                bool succeeded = summary.result == BuildResult.Succeeded;
                if (succeeded)
                {
                    Debug.Log($"<color=green>打包完成！目标平台={target} 生成位置={buildPath}</color>");
                    if (openExplorer)
                    {
                        Tools.openURL(path);
                    }
                }
                else
                {
                    Debug.LogError($"打包失败：BuildResult={summary.result}, totalErrors={summary.totalErrors}");
                }
                return succeeded;
            }
            catch (Exception e)
            {
                Debug.LogError("打包失败：" + e.ToString());
                return false;
            }
        }

        private List<string> BuildNativeModsIndexFiles(BuildTarget target)
        {
            List<string> nativeMods = new List<string>();
            var editorModLoader = new GameModEditorLoader();
            var modList = editorModLoader.LoadModsSync();
            foreach (var mod in modList)
            {
                var editorMod = (GameModEditor) mod;
                if (editorMod == null) continue;
                var modConfig = editorMod.RootConfig;

                if (modConfig == null) continue;
                
                //生成配置表
                modConfig.GenerateConfigs();
                
                var modInfo = CreateModInfo(modConfig, target);

                var xmlContent = Tools.SerializeXML(modInfo);
                
                //给临时目录也写一份
                string tempDirPath = Path.Combine(_tempAbDir, modInfo.Id + ".xml");
                File.WriteAllText(tempDirPath, xmlContent);
                
                if (modConfig.IsNativeMod)
                {
                    string targetXmlPath = Path.Combine(StreamingAssetsDir, modInfo.Id + ".xml");
                    File.WriteAllText(targetXmlPath, xmlContent);    
                    nativeMods.Add(modInfo.Id);
                }
            }

            if (nativeMods.Count > 0)
            {
                string nativeModListFilePath = Path.Combine(StreamingAssetsDir, "native_mods.txt");
                File.WriteAllText(nativeModListFilePath, string.Join(",", nativeMods.ToList()));
            }
            else
            {
                Debug.LogError("没有找到任何一个原生MOD，请检查MOD下是否至少有一个勾选了原生MOD标签");
            }

            return nativeMods;
        }

        public static GameModInfo CreateModInfo(MODRootConfig config, BuildTarget target)
        {
            var modInfo = config.CreateModInfo();
            switch (target)
            {
                case BuildTarget.Android:
                    modInfo.Platform = GameModBuildPlatform.Android;
                    break;
                case BuildTarget.StandaloneWindows64:
                    modInfo.Platform = GameModBuildPlatform.Windows;
                    break;
                case BuildTarget.StandaloneOSX:
                    modInfo.Platform = GameModBuildPlatform.MacOS;
                    break;
                case BuildTarget.iOS:
                    modInfo.Platform = GameModBuildPlatform.IOS;
                    break;
                default:
                    modInfo.Platform = GameModBuildPlatform.Unknown;
                    break;
            }

            return modInfo;
        }

        private void CopyRequiredBundleFile(string srcPath, string destPath)
        {
            if (!File.Exists(srcPath))
            {
                throw new FileNotFoundException("未找到生成的AssetBundle文件: " + srcPath, srcPath);
            }
            File.Copy(srcPath, destPath, true);
            long sizeBytes = new FileInfo(destPath).Length;
            Debug.Log($"[JynewBuilder] Copied bundle: {Path.GetFileName(destPath)} ({sizeBytes / (1024.0 * 1024.0):F2} MB)");
        }

        private void DoCopyCoreAssetBundles()
        {
            var abPath = Path.Combine(_tempAbDir, $"base_assets");
            var abDestPath = Path.Combine(StreamingAssetsDir, $"base_assets");
            CopyRequiredBundleFile(abPath, abDestPath);
        }
        
        private void DoCopyNativeModFiles(List<string> nativeMods)
        {
            foreach (var mod in nativeMods)
            {
                //拷贝相关文件到StreamingAssets下
                var abPath = Path.Combine(_tempAbDir, $"{mod}_mod");
                var abDestPath = Path.Combine(StreamingAssetsDir, $"{mod}_mod");
                CopyRequiredBundleFile(abPath, abDestPath);

                var mapPath = Path.Combine(_tempAbDir, $"{mod}_maps");
                var mapDestPath = Path.Combine(StreamingAssetsDir, $"{mod}_maps");
                CopyRequiredBundleFile(mapPath, mapDestPath);
            }
        }

        private void GenerateAssetBundlesInTempDirectory(BuildTarget target)
        {
            DirectoryInfo dirInfo = new DirectoryInfo(_tempAbDir);
            if (!dirInfo.Exists)
                dirInfo.Create();

            var manifest = BuildPipeline.BuildAssetBundles(_tempAbDir, BuildAssetBundleOptions.ChunkBasedCompression, target);
            if (manifest == null)
            {
                throw new Exception("BuildPipeline.BuildAssetBundles 返回 null（AB 打包失败）");
            }
            Debug.Log($"[JynewBuilder] Built AssetBundles ({manifest.GetAllAssetBundles().Length}): {string.Join(", ", manifest.GetAllAssetBundles())}");
        }
    }
}