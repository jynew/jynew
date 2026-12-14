// Made with Amplify Shader Editor
// Available at the Unity Asset Store - http://u3d.as/y3X 
Shader "Custom/Grass"
{
	Properties
	{
		_Cutoff( "Mask Clip Value", Float ) = 0.5
		_MainColor("Main Color", Color) = (1,1,1,1)
		_MainTex("Albedo", 2D) = "white" {}
		_GlobalWind("Global Wind", Range( 0 , 1)) = 0.5
		_Turbulence("Turbulence", Float) = 1
		_SpeedTurbulence("Speed Turbulence", Float) = 1
		_WindMain("Wind Main", Float) = 2
		_PulseFrequency("Pulse Frequency", Float) = 3
		_ToonEffect("Toon Effect",range(0,1)) = 0.5
		_Steps("Steps of toon",range(0,9)) = 3
		_OffsetScale("Offset Scale", Vector) = (0.1,0,0,0)
	}

	SubShader
	{
		Tags{ "Queue" ="AlphaTest" "RenderType"="TransparentCutout" "IgnoreProjector"="True" "IsEmissive" = "true" }
		
		LOD 500
		Cull off
		CGPROGRAM
		#include "UnityShaderVariables.cginc"
		#include "UnityPBSLighting.cginc"
		#pragma target 3.0
		#pragma surface surf UnlitGrass vertex:vertexDataFunc alphatest:_Cutoff noshadow noambient novertexlights nolightmap nodynlightmap nodirlightmap nometa noforwardadd
		#pragma multi_compile_instancing
		struct Input
		{
			float2 texcoord;
			float3 worldPos;
			float4 vertexColor : COLOR;
		};
		
		UNITY_INSTANCING_BUFFER_START(Props)
		UNITY_INSTANCING_BUFFER_END(Props)

		uniform float _SpeedTurbulence;
		uniform float _Turbulence;
		uniform float _GlobalWind;
		uniform float _WindMain;
		uniform float _PulseFrequency;
		uniform sampler2D _MainTex;
		uniform float4 _MainTex_ST;
		uniform float4 _MainColor;
		uniform float4 _OffsetScale;
		float _Steps;
		float _ToonEffect;

		void vertexDataFunc(inout appdata_full v, out Input o )
		{
			UNITY_INITIALIZE_OUTPUT( Input, o );
			float3 ase_vertexNormal = v.normal.xyz;
			float simplePerlin3D16 = sin(dot(ase_vertexNormal, float3(12.9898, 78.233, 37.719)));
			float3 ase_objectScale = float3( length( unity_ObjectToWorld[ 0 ].xyz ), length( unity_ObjectToWorld[ 1 ].xyz ), length( unity_ObjectToWorld[ 2 ].xyz ) );
			float3 ase_worldPos = mul( unity_ObjectToWorld, v.vertex );
			float temp_output_323_0 = ( ase_worldPos.x * 0.2 );
			float4 transform57 = mul(unity_WorldToObject,float4( ( _GlobalWind * v.color.r * ase_objectScale * _OffsetScale.xyz * _WindMain * (0.1 + (( cos( ( ( _PulseFrequency * (_Time.y + v.normal.y) ) + temp_output_323_0 ) ) - sin( ( _Time.z + v.normal.z + temp_output_323_0 ) ) ) - -1.0) * (1.0 - 0.1) / (1.0 - -1.0)) ) , 0.0 ));
			float4 Wind390 = ( float4( ( 0.01 * sin( ( _Time.y * ( 20.0 * simplePerlin3D16 ) * _SpeedTurbulence * v.color.b ) ) * ( _Turbulence * ase_vertexNormal * v.color.g ) * _GlobalWind ) , 0.0 ) + transform57 );
			o.texcoord = TRANSFORM_TEX(v.texcoord, _MainTex);
			v.vertex.xyz += Wind390.xyz;
		}

		inline half4 LightingUnlitGrass(SurfaceOutput s, half3 lightDir, half atten)
		{
			return half4(0, 0, 0, s.Alpha);
		}

		void surf( Input i , inout SurfaceOutput o )
		{
			float4 c = tex2D( _MainTex, i.texcoord) * _MainColor;
			o.Emission = c.rgb;
			o.Alpha = c.a;
		}
		ENDCG
	}
	Fallback "Transparent/Cutout/VertexLit"
}