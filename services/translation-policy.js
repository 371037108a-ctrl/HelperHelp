(function(root,factory){const value=factory();if(typeof module==='object'&&module.exports)module.exports=value;else root.FreeTranslationPolicy=value;})(typeof window!=='undefined'?window:this,function(){
return Object.freeze({version:1,activeProviders:['ali'],order:['volc','ali','microsoft'],reservePercent:1,providers:{volc:{freeCharacters:2000000,stopCharacters:1980000,period:'china-calendar-month'},ali:{freeCharacters:1000000,stopCharacters:990000,period:'china-calendar-month'},microsoft:{freeCharacters:2000000,stopCharacters:1980000,period:'rolling-33-days',requiredTier:'F0'}}});
});
