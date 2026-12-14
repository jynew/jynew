// Upgrade NOTE: replaced 'mul(UNITY_MATRIX_MVP,*)' with 'UnityObjectToClipPos(*)'

// Upgrade NOTE: replaced '_World2Object' with 'unity_WorldToObject'

Shader "JYX2/BigMapTree"{
    Properties {
        _MainTex ("Main Tex", 2D) = "white" {}
        _Color ("Color Tint", Color) = (1, 1, 1, 1)
    }
    SubShader {
        Tags {"Queue"="Transparent" "IgnoreProjector"="True" "RenderType"="Transparent" "DisableBatching"="True"}
        Cull off
            Pass { 
                Tags { "LightMode"="ForwardBase" }

                ZWrite On
                    Blend SrcAlpha OneMinusSrcAlpha
                    Cull Off

                    CGPROGRAM

#pragma vertex vert
#pragma fragment frag
#pragma multi_compile_instancing

#include "Lighting.cginc"

                    sampler2D _MainTex;
                float4 _MainTex_ST;
                fixed4 _Color;

                struct a2v {
                    float4 vertex : POSITION;
                    float4 texcoord : TEXCOORD0;
                    UNITY_VERTEX_INPUT_INSTANCE_ID
                };

                struct v2f {
                    float4 pos : SV_POSITION;
                    float2 uv : TEXCOORD0;
                };

                v2f vert (a2v v) {
                    v2f o;
                    UNITY_SETUP_INSTANCE_ID(v);

                    float3 upCamVec = float3( 0, 1, 0 );
                    float3 forwardCamVec = -normalize( UNITY_MATRIX_V._m20_m21_m22 );
                    float3 rightCamVec = normalize( UNITY_MATRIX_V._m00_m01_m02 );
                    float3x3 rotationCamMatrix = float3x3( rightCamVec, upCamVec, forwardCamVec );
                    float3 scaledLocal = float3(
                        v.vertex.x * length( unity_ObjectToWorld._m00_m10_m20 ),
                        v.vertex.y * length( unity_ObjectToWorld._m01_m11_m21 ),
                        v.vertex.z * length( unity_ObjectToWorld._m02_m12_m22 ));
                    float3 worldPos = mul( scaledLocal, rotationCamMatrix ) + unity_ObjectToWorld._m03_m13_m23;

                    o.pos = mul(UNITY_MATRIX_VP, float4(worldPos, 1.0));
                    o.uv = TRANSFORM_TEX(v.texcoord,_MainTex);
                    o.uv.x = 1 - o.uv.x;

                    return o;
                }

                fixed4 frag (v2f i) : SV_Target {
                    fixed4 c = tex2D (_MainTex, i.uv);
                    c.rgb *= _Color.rgb;

                    return c;
                }

                ENDCG
            }
    } 
    FallBack "Transparent/VertexLit"
}
