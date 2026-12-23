package com.mebo.robot3;

/** Pure GATT selection and pre-handshake command gate. Android GATT property/type constants. */
final class BleWritePolicy {
    static final int PROPERTY_WRITE_NO_RESPONSE=0x04, PROPERTY_WRITE=0x08;
    static final int WRITE_TYPE_NO_RESPONSE=1, WRITE_TYPE_DEFAULT=2;
    private BleWritePolicy(){}
    static boolean supports(int properties,int type){
        if(type==WRITE_TYPE_NO_RESPONSE)return (properties&PROPERTY_WRITE_NO_RESPONSE)!=0;
        if(type==WRITE_TYPE_DEFAULT)return (properties&PROPERTY_WRITE)!=0;
        return false;
    }
    static int preferred(int properties){
        if(supports(properties,WRITE_TYPE_NO_RESPONSE))return WRITE_TYPE_NO_RESPONSE;
        return supports(properties,WRITE_TYPE_DEFAULT)?WRITE_TYPE_DEFAULT:0;
    }
    static int alternate(int properties,int current){
        int next=current==WRITE_TYPE_NO_RESPONSE?WRITE_TYPE_DEFAULT:WRITE_TYPE_NO_RESPONSE;
        return supports(properties,next)?next:0;
    }
    static boolean allowedBeforeVerification(String command){
        return "?".equals(command)||"STOP".equals(command);
    }
}
