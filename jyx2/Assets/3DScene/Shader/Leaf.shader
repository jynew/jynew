Shader "Custom/Leaf"
{
	Properties
	{
		_Cutoff( "Mask Clip Value", Float ) = 0.5
		_MainColor("MainColor", Color) = (1,1,1,0)
		_MainTex("MainTex", 2D) = "white" {}
		_EmissionColor("EmissionColor", Color) = (1,1,1,0)
		_EmissionTexture("EmissionTexture", 2D) = "white" {}
		[Space(40)]_FlashScale("FlashScale", Range( 0 , 1)) = 0.5
		_TheFlashColor("TheFlashColor", Color) = (0,0,0,0)
		_FlashIntensity("FlashIntensity", Range( 0 , 1)) = 0.6
		_FlashSpeedX("FlashSpeedX", Range( -5 , 5)) = 0.5
		_FlashSpeedY("FlashSpeedY", Range( -5 , 5)) = 0
		_Visibility("Visibility", Range( 0 , 1)) = 1
		_FlashTex("FlashTex", 2D) = "white" {}
		_GlobalWind("GlobalWind", Range( 0 , 1)) = 0.5
		_Turbulence("Turbulence", Float) = 1
		_SpeedTurbulence("SpeedTurbulence", Float) = 0.5
		_WindMain("WindMain", Float) = 2
		_PulseFrequency("PulseFrequency", Float) = 3
		_OffsetScale("OffsetScale", Vector) = (0,0,0,0)
		[Space(40)]
		[KeywordEnum(OFF, ON)] _DISSOLVE("Dissolve switch", Float) = 0
		_DissolveNoiseTex("DissolveNoiseTex",2D) = "white" {}
		_DissolveRatio("_DissolveRatio",Range(0,1)) = 0
		_WorkDistance("Work Distance", Float) = 5
		[HideInInspector] _texcoord( "", 2D ) = "white" {}
		[HideInInspector] __dirty( "", Int ) = 1
	}

	SubShader
	{
		Tags{ "RenderType" = "TransparentCutout"  "Queue" = "AlphaTest+0" "IgnoreProjector" = "True" "IsEmissive" = "true"  }
		LOD 1000
		Cull Off
		CGPROGRAM
		#include "UnityShaderVariables.cginc"
		#pragma target 3.0
		#pragma surface surf Lambert keepalpha addshadow fullforwardshadows exclude_path:deferred
		#pragma multi_compile_instancing
		#pragma shader_feature_local _DISSOLVE_OFF _DISSOLVE_ON

		struct Input
		{
			half2 uv_texcoord;
			half4 screenPos;
			half3 worldPos;
		};

		uniform half _SpeedTurbulence;
		uniform half _Turbulence;
		uniform half _GlobalWind;
		uniform half3 _OffsetScale;
		uniform half _WindMain;
		uniform half _PulseFrequency;
		uniform half _FlashIntensity;
		uniform half _Visibility;
		uniform sampler2D _FlashTex;
		uniform half _FlashScale;
		uniform half _FlashSpeedX;
		uniform half _FlashSpeedY;
		uniform half4 _TheFlashColor;
		uniform half4 _MainColor;
		uniform sampler2D _MainTex;
		uniform half4 _MainTex_ST;
		uniform half4 _EmissionColor;
		uniform sampler2D _EmissionTexture;
		uniform half4 _EmissionTexture_ST;
		uniform half _Cutoff = 0.5;
		uniform half _DissolveRatio;
		uniform sampler2D _DissolveNoiseTex;
		uniform half _WorkDistance;
		half4 _PlayerPos;


		void surf(Input i, inout SurfaceOutput o)
		{
#if _DISSOLVE_ON
				half toCamera = distance(i.worldPos, _WorldSpaceCameraPos.xyz);
				half playerToCamera = distance(_PlayerPos.xyz, _WorldSpaceCameraPos.xyz);
				half gradient = tex2D(_DissolveNoiseTex, i.uv_texcoord).r;
				if (toCamera < playerToCamera)
					clip(gradient - _DissolveRatio + (toCamera - _WorkDistance) / _WorkDistance);
#endif

			half2 uv_MainTex = i.uv_texcoord * _MainTex_ST.xy + _MainTex_ST.zw;
			half4 tex2DNode3 = tex2D(_MainTex, uv_MainTex);
			clip(tex2DNode3.a - _Cutoff);

			half4 ase_screenPos = half4(i.screenPos.xyz, i.screenPos.w + 0.00000000001);
			half4 ase_screenPosNorm = ase_screenPos / ase_screenPos.w;
			ase_screenPosNorm.z = (UNITY_NEAR_CLIP_VALUE >= 0) ? ase_screenPosNorm.z : ase_screenPosNorm.z * 0.5 + 0.5;
			half2 appendResult77 = (half2(ase_screenPosNorm.x, ase_screenPosNorm.y));
			half2 appendResult68 = (half2(((appendResult77 * _FlashScale).x + (_FlashSpeedX * _Time.y)), (0.0 + (_Time.y * _FlashSpeedY))));
			o.Albedo = (((_FlashIntensity * _Visibility * tex2D(_FlashTex, appendResult68).a) * _TheFlashColor) + (_MainColor * tex2DNode3)).rgb;
			half2 uv_EmissionTexture = i.uv_texcoord * _EmissionTexture_ST.xy + _EmissionTexture_ST.zw;
			o.Emission = (_EmissionColor * tex2D(_EmissionTexture, uv_EmissionTexture)).rgb;
			o.Alpha = 1;
		}

		ENDCG
	}


	SubShader
	{
		Tags{ "RenderType" = "TransparentCutout"  "Queue" = "AlphaTest+0" "IgnoreProjector" = "True" "IsEmissive" = "true"  }
		LOD 0
		Cull Off
		CGPROGRAM
		#include "UnityShaderVariables.cginc"
		#pragma target 3.0
		#pragma surface surf Lambert keepalpha addshadow fullforwardshadows exclude_path:deferred 
		#pragma multi_compile_instancing
		struct Input
		{
			half4 screenPos;
			half2 uv_texcoord;
		};

		uniform half _FlashIntensity;
		uniform half _Visibility;
		uniform sampler2D _FlashTex;
		uniform half _FlashScale;
		uniform half _FlashSpeedX;
		uniform half _FlashSpeedY;
		uniform half4 _TheFlashColor;
		uniform half4 _MainColor;
		uniform sampler2D _MainTex;
		uniform half4 _MainTex_ST;
		uniform half4 _EmissionColor;
		uniform sampler2D _EmissionTexture;
		uniform half4 _EmissionTexture_ST;
		uniform half _Cutoff = 0.5;

		void surf( Input i , inout SurfaceOutput o )
		{
			half2 uv_MainTex = i.uv_texcoord * _MainTex_ST.xy + _MainTex_ST.zw;
			half4 tex2DNode3 = tex2D( _MainTex, uv_MainTex );
			clip( tex2DNode3.a - _Cutoff );

			half4 ase_screenPos = half4( i.screenPos.xyz , i.screenPos.w + 0.00000000001 );
			half4 ase_screenPosNorm = ase_screenPos / ase_screenPos.w;
			ase_screenPosNorm.z = ( UNITY_NEAR_CLIP_VALUE >= 0 ) ? ase_screenPosNorm.z : ase_screenPosNorm.z * 0.5 + 0.5;
			half2 appendResult77 = (half2(ase_screenPosNorm.x , ase_screenPosNorm.y));
			half2 appendResult68 = (half2(( ( appendResult77 * _FlashScale ).x + ( _FlashSpeedX * _Time.y ) ) , ( 0.0 + ( _Time.y * _FlashSpeedY ) )));
			o.Albedo = ( ( ( _FlashIntensity * _Visibility * tex2D( _FlashTex, appendResult68 ).a ) * _TheFlashColor ) + ( _MainColor * tex2DNode3 ) ).rgb;
			half2 uv_EmissionTexture = i.uv_texcoord * _EmissionTexture_ST.xy + _EmissionTexture_ST.zw;
			o.Emission = ( _EmissionColor * tex2D( _EmissionTexture, uv_EmissionTexture ) ).rgb;
			o.Alpha = 1;
		}

		ENDCG
	}

	Fallback "Diffuse"
}